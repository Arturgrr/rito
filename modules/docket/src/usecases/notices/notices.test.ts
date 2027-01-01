import { asAgent, createModuleTestApp } from "@rito/module-kit/testing";
import { afterAll, beforeAll, beforeEach, expect, test } from "vitest";
import {
	CNJ,
	createOffice,
	createWorld,
	djenItem,
	type Office,
	OTHER_CNJ,
	TODAY,
} from "../../testing/courts.ts";

let database: Awaited<ReturnType<typeof createWorld>>["database"];
let office: Office;
let app: Awaited<ReturnType<typeof createModuleTestApp>>;
let caller: () => Office["ctx"];
beforeAll(async () => {
	({ database } = await createWorld());
});
beforeEach(async () => {
	office = createOffice(database);
	caller = () => office.ctx;
	app = await createModuleTestApp(office.routes, () => caller());
});
afterAll(() => database?.close());

const manual = {
	courtCode: "TRT3",
	cnjNumber: OTHER_CNJ,
	availableOn: "2026-06-12",
	kind: "Intimação",
	text: "Audiência designada. Parte com CPF 111.222.333-44.",
};
async function register(body: Record<string, unknown> = {}) {
	const response = await app.inject({
		method: "POST",
		url: "/notices",
		payload: { ...manual, ...body },
	});
	expect(response.statusCode).toBe(201);
	return response.json();
}
const post = (url: string, payload: Record<string, unknown> = {}) =>
	app.inject({ method: "POST", url, payload });
const listTool = async (input: Record<string, unknown> = {}) =>
	(await office.tool("list_court_notices").run(asAgent(office.ctx), input)) as {
		notices: { id: string; excerpt: string }[];
		more: boolean;
		freshness: { reliable: boolean; warning: string | null };
	};

test("publicação cadastrada à mão segue o caminho normal e não se repete", async () => {
	const created = await register();
	expect(created).toMatchObject({
		origin: "manual",
		publishedOn: "2026-06-15",
		handled: false,
	});
	expect(await office.events("courts.notice_received")).toHaveLength(1);
	expect((await post("/notices", manual)).statusCode).toBe(409);
	expect(
		(await post("/notices", { ...manual, availableOn: "2026-06-16" }))
			.statusCode,
	).toBe(400);
});

test("marcar e desmarcar como tratada, com nota e histórico", async () => {
	const { id, version } = await register();
	const handled = await post(`/notices/${id}/handle`, {
		version,
		dismiss: "readings",
		note: "Prazo lançado",
	});
	expect(handled.statusCode).toBe(204);
	expect(
		(await post(`/notices/${id}/handle`, { version, dismiss: "nothing" }))
			.statusCode,
	).toBe(409);
	expect((await app.inject(`/notices/${id}`)).json()).toMatchObject({
		handled: true,
		handledNote: "Prazo lançado",
		handledBy: office.ctx.actor.kind === "user" ? office.ctx.actor.userId : "",
	});
	expect(
		await office.useCases.listUnhandledNotices.execute(office.ctx, 5),
	).toEqual([]);
	expect((await post(`/notices/${id}/unhandle`)).statusCode).toBe(204);
	const detail = (await app.inject(`/notices/${id}`)).json();
	expect(detail.handled).toBe(false);
	expect(detail.history.map((row: { action: string }) => row.action)).toEqual([
		"handled",
		"unhandled",
	]);
});

test("não dá para marcar como tratada uma versão que o tribunal já mudou", async () => {
	const { id, version } = await register();
	await database.asOwner(
		"update docket.notices set version = version + 1 where id = $1",
		[id],
	);
	const response = await post(`/notices/${id}/handle`, {
		version,
		dismiss: "nothing",
	});
	expect(response.statusCode).toBe(409);
	expect(response.json().message).toContain("Leia de novo");
});

test("filtros da lista", async () => {
	const trt = await register();
	const tj = await register({
		courtCode: "TJMG",
		cnjNumber: CNJ,
		availableOn: TODAY,
		text: "Sentença com 100% de procedência.",
	});
	await post(`/notices/${tj.id}/handle`, {
		version: tj.version,
		dismiss: "nothing",
	});
	const ids = async (query: string) =>
		(await app.inject(`/notices?${query}`))
			.json()
			.items.map((row: { id: string }) => row.id);
	expect(await ids("")).toEqual([tj.id, trt.id]);
	expect(await ids("handled=false")).toEqual([trt.id]);
	expect(await ids("handled=true")).toEqual([tj.id]);
	expect(await ids("courtCode=TRT3")).toEqual([trt.id]);
	expect(await ids(`from=${TODAY}`)).toEqual([tj.id]);
	expect(await ids("to=2026-06-12")).toEqual([trt.id]);
	expect(await ids("text=AUDI%C3%8ANCIA")).toEqual([trt.id]);
	expect(await ids("text=0000001-00.2026")).toEqual([tj.id]);
	// "%" é letra comum, não curinga.
	expect(await ids("text=0%25")).toEqual([tj.id]);
	const paged = (await app.inject("/notices?pageSize=1&page=2")).json();
	expect(paged).toMatchObject({ total: 2, items: [{ id: trt.id }] });
});

test("vínculo escolhido por pessoa vale mais que o automático", async () => {
	const notice = await register();
	const other = office.addCase();
	const link = (payload: Record<string, unknown>) =>
		app.inject({ method: "PUT", url: `/notices/${notice.id}/link`, payload });
	expect(
		(await link({ caseId: null, proceedingId: other.proceedings[0].id }))
			.statusCode,
	).toBe(400);
	expect((await link({ caseId: crypto.randomUUID() })).statusCode).toBe(404);
	expect((await link({ caseId: other.id })).statusCode).toBe(204);
	office.addCase({ cnjNumber: OTHER_CNJ, courtCode: "TRT3" });
	await office.runJob("schedule-sync");
	expect((await app.inject(`/notices/${notice.id}`)).json().caseId).toBe(
		other.id,
	);
});

test("agente e rotina automática não fazem nenhuma ação crítica", async () => {
	const { id, version } = await register();
	const requests = [
		["POST", "/notices", manual],
		["POST", `/notices/${id}/handle`, { version, dismiss: "nothing" }],
		[
			"POST",
			"/notices/handle-older",
			{
				availableThrough: "2026-06-01",
				fingerprint: "x",
				dismiss: "suggestions",
			},
		],
		["GET", "/notices/handle-older?availableThrough=2026-06-01", undefined],
		["POST", `/notices/${id}/unhandle`, {}],
		["PUT", `/notices/${id}/link`, { caseId: null }],
		["POST", "/sync", {}],
		["POST", `/sync/problems/${id}/resolve`, {}],
	] as const;
	const system = {
		...office.ctx,
		actor: { kind: "system" as const, job: "teste" },
	};
	for (const ctx of [asAgent(office.ctx), system]) {
		caller = () => ctx;
		for (const [method, url, payload] of requests) {
			const response = await app.inject({
				method,
				url,
				...(payload && { payload }),
			});
			expect([url, response.json().code]).toEqual([url, "human_required"]);
		}
	}
	caller = () => asAgent(office.ctx);
	for (const url of [
		"/notices",
		`/notices/${id}`,
		"/sync",
		`/datajud/${crypto.randomUUID()}`,
	]) {
		const response = await app.inject(url);
		expect([url, response.json().code]).toEqual([url, "human_required"]);
	}
	const effects = office.agentTools.map(({ effect }) => effect);
	expect(effects).toEqual(["read", "read", "read"]);
});

test("sincronizar agora só põe na fila", async () => {
	expect((await post("/sync")).statusCode).toBe(202);
	expect(office.jobs.jobs).toEqual([
		expect.objectContaining({
			job: "schedule-sync",
			payload: { force: true },
			singletonKey: "manual",
		}),
	]);
	expect(office.courts.calls).toHaveLength(0);
});

test("agente não vê publicação de caso sigiloso nem marcada como segredo", async () => {
	const open = office.addCase();
	office.addCase({ cnjNumber: OTHER_CNJ, courtCode: "TRT3", sealed: true });
	const visible = djenItem();
	const sealed = djenItem({ numero_processo: OTHER_CNJ });
	const secret = djenItem({
		numero_processo: "00000030020268130003",
		texto: "<td>AUTOR</td><td>: Segredo de Justi&ccedil;a</td>",
	});
	const hiddenParty = djenItem({
		numero_processo: "00000050020268130005",
		destinatarios: [{ comunicacao_id: 1, nome: "SIGILO", polo: "A" }],
	});
	const unlinked = djenItem({ numero_processo: "00000040020268130004" });
	office.addOab();
	office.courts.items = [visible, sealed, secret, hiddenParty, unlinked];
	await office.sync();

	const rows = await office.rows("notices");
	const idOf = (cnj: string) =>
		String(rows.find((row) => row.cnj_number === cnj)?.id);
	const { notices, more } = await listTool({ limit: 20 });
	expect(notices.map(({ id }) => id).sort()).toEqual(
		[idOf(CNJ), idOf("00000040020268130004")].sort(),
	);
	expect(more).toBe(false);
	expect(
		await office.useCases.listUnhandledNotices.execute(asAgent(office.ctx), 20),
	).toHaveLength(2);
	expect(
		await office.useCases.listUnhandledNotices.execute(office.ctx, 20),
	).toHaveLength(5);
	const read = (id: string) =>
		office.tool("get_court_notice").run(asAgent(office.ctx), { id });
	await expect(read(idOf(CNJ))).resolves.toMatchObject({ caseId: open.id });
	await expect(read(idOf(OTHER_CNJ))).rejects.toThrow("não encontramos");
	await expect(read(idOf("00000030020268130003"))).rejects.toThrow(
		"não encontramos",
	);

	// Mesmo que a publicação ainda não tenha sido vinculada ao caso oculto.
	await database.asOwner(
		"update docket.notices set case_id = null, proceeding_id = null where tenant_id = $1",
		[office.ctx.tenantId],
	);
	await expect(read(idOf(OTHER_CNJ))).rejects.toThrow("não encontramos");
	// Na dúvida, nada aparece.
	office.broken.cases = true;
	await expect(read(idOf(CNJ))).rejects.toThrow();
});

test("agente recebe texto em partes, sem CPF, e aviso quando a consulta não está em dia", async () => {
	const text = `CPF 111.222.333-44 e CNPJ 11.222.333/0001-44. ${"palavra ".repeat(3_000)}fim`;
	office.addCase({ cnjNumber: OTHER_CNJ, courtCode: "TRT3" });
	const { id } = await register({ text });
	const list = await listTool();
	expect(list.notices[0]?.excerpt).toContain("[CPF/CNPJ oculto]");
	expect(list.freshness).toMatchObject({
		reliable: false,
		warning: expect.stringContaining("não afirme que não há novidade"),
	});
	let offset: number | null = 0;
	let whole = "";
	while (offset !== null) {
		const part = (await office
			.tool("get_court_notice")
			.run(asAgent(office.ctx), { id, offset })) as {
			text: string;
			nextOffset: number | null;
		};
		expect(part.text.length).toBeLessThanOrEqual(12_000);
		whole += part.text;
		offset = part.nextOffset;
	}
	expect(whole).not.toMatch(/111\.222|0001-44/);
	expect(whole.endsWith("fim")).toBe(true);
	expect((await app.inject(`/notices/${id}`)).json().text).toContain(
		"111.222.333-44",
	);
});

const secretItem = (overrides: Record<string, unknown> = {}) =>
	djenItem({
		texto: "AUTOR: Segredo de Justi&ccedil;a. Fica intimado.",
		...overrides,
	});
const seenByAgent = () =>
	office.useCases.listUnhandledNotices.execute(asAgent(office.ctx), 20);

test("segredo indicado pelo tribunal fecha o processo, sem desfazer liberação posterior", async () => {
	const created = office.addCase();
	office.courts.items = [secretItem()];
	await office.sync();
	expect(office.sealedByCourt).toEqual([created.proceedings[0].id]);
	expect(await seenByAgent()).toEqual([]);

	// A pessoa liberou sabendo do segredo: nova publicação em segredo não cancela a decisão.
	office.released.add(created.id);
	office.courts.items.push(secretItem({ texto: "Segredo de Justiça. Outra." }));
	office.clock.advanceHours(13);
	await office.sync();
	expect(office.sealedByCourt).toHaveLength(1);
	expect(await seenByAgent()).toHaveLength(2);

	// A pessoa tirou o segredo do processo e o tribunal indicou de novo: fecha outra vez.
	created.proceedings[0].sealed = false;
	office.courts.items.push(
		secretItem({ texto: "Segredo de Justiça. Mais uma." }),
	);
	office.clock.advanceHours(13);
	await office.sync();
	expect(office.sealedByCourt).toHaveLength(2);
	expect(await seenByAgent()).toEqual([]);
});

test("falha ao fechar não perde a publicação, que fica oculta até a rotina conseguir", async () => {
	office.addCase();
	office.courts.items = [secretItem()];
	office.broken.sealing = true;
	await office.sync();
	expect(await office.rows("notices")).toHaveLength(1);
	expect(await office.events("courts.notice_received")).toHaveLength(1);
	expect(office.sealedByCourt).toEqual([]);
	expect(await seenByAgent()).toEqual([]);
	office.broken.sealing = false;
	await office.runJob("schedule-sync");
	await office.runJob("schedule-sync");
	expect(office.sealedByCourt).toHaveLength(1);
});

test("vínculo posterior, automático ou por pessoa, também fecha o processo", async () => {
	office.addOab();
	office.courts.items = [secretItem()];
	await office.sync();
	const created = office.addCase({ monitored: false });
	await office.announceProceeding(created.id, created.proceedings[0]);
	expect(office.sealedByCourt).toEqual([created.proceedings[0].id]);

	const chosen = office.addCase({ cnjNumber: OTHER_CNJ });
	const { id } = await register({
		cnjNumber: null,
		text: "Segredo de justiça.",
	});
	const response = await app.inject({
		method: "PUT",
		url: `/notices/${id}/link`,
		payload: { caseId: chosen.id, proceedingId: chosen.proceedings[0].id },
	});
	expect(response.statusCode).toBe(204);
	expect(office.sealedByCourt[1]).toBe(chosen.proceedings[0].id);
	expect(await seenByAgent()).toEqual([]);
});

test("cópia que só ela indica segredo fecha a publicação inteira", async () => {
	office.addCase();
	const act = { texto: "Intimação da sentença." };
	office.courts.items = [
		djenItem(act),
		djenItem({
			...act,
			destinatarios: [{ comunicacao_id: 1, nome: "SIGILO", polo: "P" }],
		}),
	];
	await office.sync();
	await office.runJob("schedule-sync");
	expect(await office.rows("notices")).toMatchObject([{ secret: true }]);
	expect(office.sealedByCourt).toHaveLength(1);
});

test("agente não descobre CPF buscando pedaços dele", async () => {
	const owner = office.addCase({ cnjNumber: OTHER_CNJ, courtCode: "TRT3" });
	await register();
	const found = async (text: string) =>
		(await listTool({ text })).notices.length;
	expect(await found("audiência")).toBe(1);
	expect(await found("AUDIENCIA")).toBe(1);
	expect(await found("111.222")).toBe(0);
	expect(await found("333-44")).toBe(0);
	expect(await found("0000002-00.2026")).toBe(1);
	expect(owner.id).toBeTruthy();
	// A pessoa continua achando.
	const people = (await app.inject("/notices?text=111.222")).json();
	expect(people.total).toBe(1);
});

test("publicação sem caso: agente sabe que existe, sem texto nem número", async () => {
	const { id } = await register();
	const list = await listTool();
	expect(list.notices).toEqual([
		{
			id,
			courtCode: "TRT3",
			availableOn: "2026-06-12",
			publishedOn: "2026-06-15",
			handled: false,
			status: "active",
			ownershipDoubtful: false,
			withheld: expect.stringContaining("vincular"),
		},
	]);
	const one = await office
		.tool("get_court_notice")
		.run(asAgent(office.ctx), { id });
	expect(one).toEqual(list.notices[0]);
	const [summary] = await office.useCases.listUnhandledNotices.execute(
		asAgent(office.ctx),
		5,
	);
	expect(summary).toMatchObject({ id, cnjNumber: null });
	expect(JSON.stringify(summary)).not.toContain("Audiência");
	// A busca por texto não pode servir para adivinhar o que está escondido, mas avisa que não olhou.
	const search = await listTool({ text: "audiência" });
	expect(search.notices).toEqual([]);
	expect(search).toMatchObject({ unlinkedNotSearched: true });
});

test("vincular e desvincular avisam os outros módulos e ficam distintos no histórico", async () => {
	const { id } = await register({ cnjNumber: null });
	const target = office.addCase();
	const proceedingId = target.proceedings[0].id;
	const link = (payload: Record<string, unknown>) =>
		app.inject({ method: "PUT", url: `/notices/${id}/link`, payload });
	await link({ caseId: target.id, proceedingId });
	await link({ caseId: target.id, proceedingId });
	await link({ caseId: null });
	const chosen = { noticeId: id, chosenByPerson: true, secret: false };
	const events = await office.events("courts.notice_linked");
	expect(events.map(({ payload }) => payload)).toEqual([
		{ ...chosen, caseId: target.id, proceedingId },
		{ ...chosen, caseId: null, proceedingId: null },
	]);
	const { history } = (await app.inject(`/notices/${id}`)).json();
	expect(history.map((row: { action: string }) => row.action)).toEqual([
		"linked",
		"unlinked",
	]);
});

test("a lista traz o título do caso, e continua funcionando sem o módulo de casos", async () => {
	office.addCase({ cnjNumber: OTHER_CNJ, courtCode: "TRT3" });
	await register();
	await register({ cnjNumber: null, text: "Outra publicação qualquer." });
	const titles = async () =>
		(await app.inject("/notices"))
			.json()
			.items.map((row: { caseTitle: string | null }) => row.caseTitle);
	expect(await titles()).toEqual([null, "Caso de teste"]);
	office.broken.cases = true;
	expect(await titles()).toEqual([null, null]);
});

test("marcar como tratada avisa os outros módulos uma vez, com o que dispensar", async () => {
	const { id, version } = await register();
	const handle = (payload: Record<string, unknown>) =>
		post(`/notices/${id}/handle`, payload);
	const dismiss = "readings";
	expect((await handle({ version })).statusCode).toBe(400);
	expect((await handle({ version: version + 1, dismiss })).statusCode).toBe(
		409,
	);
	expect(await office.events("courts.notice_handled")).toEqual([]);
	expect((await handle({ version, dismiss })).statusCode).toBe(204);
	expect((await handle({ version, dismiss })).statusCode).toBe(409);
	const events = await office.events("courts.notice_handled");
	expect(events.map(({ payload }) => payload)).toEqual([
		{ noticeId: id, dismiss },
	]);
	const { history } = (await app.inject(`/notices/${id}`)).json();
	expect(history).toMatchObject([{ action: "handled", dismiss }]);
});

test("primeiro dia: marca de uma vez as antigas que a pessoa conferiu, e só elas", async () => {
	const on = (availableOn: string) =>
		register({ availableOn, text: `Publicação de ${availableOn}.` });
	const first = await on("2026-04-02");
	const done = await on("2026-04-20");
	await post(`/notices/${done.id}/handle`, {
		version: done.version,
		dismiss: "nothing",
	});
	const last = await on("2026-06-10");
	const recent = await on("2026-06-11");
	const availableThrough = "2026-06-10";
	const preview = async (date: string) =>
		app.inject(`/notices/handle-older?availableThrough=${date}`);
	expect((await preview(availableThrough)).json()).toEqual({
		fingerprint: expect.any(String),
		count: 2,
		firstAvailableOn: "2026-04-02",
		lastAvailableOn: "2026-06-10",
	});
	expect((await preview("2026-01-01")).json()).toEqual({
		fingerprint: expect.any(String),
		count: 0,
		firstAvailableOn: null,
		lastAvailableOn: null,
	});

	const { fingerprint } = (await preview(availableThrough)).json();
	const run = (body: Record<string, unknown>) =>
		post("/notices/handle-older", {
			availableThrough,
			fingerprint,
			dismiss: "suggestions",
			...body,
		});
	const pending = async () =>
		(await app.inject("/notices?handled=false"))
			.json()
			.items.map(({ id }: { id: string }) => id);
	const before = await office.events("courts.notice_handled");

	// Recente demais: precisa ser lida.
	expect((await preview("2026-06-11")).statusCode).toBe(400);
	expect((await run({ availableThrough: "2026-06-11" })).statusCode).toBe(400);
	// Chegou mais uma entre conferir e confirmar.
	const late = await on("2026-05-05");
	expect((await run({})).statusCode).toBe(409);
	expect(await pending()).toHaveLength(4);
	expect(await office.events("courts.notice_handled")).toEqual(before);

	const current = (await preview(availableThrough)).json();
	expect(current.count).toBe(3);
	const again = { fingerprint: current.fingerprint };
	const done3 = await run(again);
	expect(done3.statusCode).toBe(200);
	expect(done3.json()).toEqual({ handled: 3 });
	expect(await pending()).toEqual([recent.id]);
	const events = (await office.events("courts.notice_handled")).slice(
		before.length,
	);
	expect(
		events
			.map(({ payload }) => (payload as { noticeId: string }).noticeId)
			.sort(),
	).toEqual([first.id, last.id, late.id].sort());
	expect(events[0]?.payload).toMatchObject({ dismiss: "suggestions" });
	const { history, handledNote } = (
		await app.inject(`/notices/${first.id}`)
	).json();
	expect(history).toMatchObject([
		{ action: "handled", dismiss: "suggestions" },
	]);
	expect(handledNote).toContain("10/06/2026");
	expect((await run(again)).statusCode).toBe(409);
	const audits = (await office.events("audit.entry_recorded")).flatMap(
		({ payload }) => {
			const { action, summary } = payload as {
				action: string;
				summary: string;
			};
			return action === "notice.older_handled" ? [summary] : [];
		},
	);
	expect(audits).toEqual([expect.stringMatching(/^3 .*10\/06\/2026/)]);
});

test("marcar as antigas recusa troca com a mesma quantidade e publicação alterada no meio", async () => {
	office.addCase();
	const item = djenItem({ data_disponibilizacao: "2026-06-01" });
	office.courts.items = [item];
	await office.sync();
	const first = await register({ availableOn: "2026-05-05" });
	const availableThrough = "2026-06-01";
	const preview = async () =>
		(
			await app.inject(
				`/notices/handle-older?availableThrough=${availableThrough}`,
			)
		).json();
	const run = (fingerprint: string) =>
		post("/notices/handle-older", {
			availableThrough,
			fingerprint,
			dismiss: "nothing",
		});

	// Uma sai e outra entra: a quantidade é a mesma.
	const swapped = await preview();
	await post(`/notices/${first.id}/handle`, {
		version: first.version,
		dismiss: "nothing",
	});
	await register({ availableOn: "2026-05-06", text: "Outra publicação." });
	expect((await preview()).count).toBe(swapped.count);
	expect((await run(swapped.fingerprint)).statusCode).toBe(409);

	// O tribunal altera uma delas.
	const rectified = await preview();
	item.texto = "Texto alterado pelo tribunal.";
	office.clock.advanceHours(25);
	await office.sync();
	expect((await preview()).count).toBe(rectified.count);
	expect((await run(rectified.fingerprint)).statusCode).toBe(409);
	expect(await office.events("courts.notice_handled")).toHaveLength(1);

	const response = await run((await preview()).fingerprint);
	expect(response.json()).toEqual({ handled: 2 });
});

test("dúvida sobre de quem é a publicação aparece na tela e para o agente, até ter caso", async () => {
	office.addOab("12345", "Joana Exemplo");
	office.courts.items = [djenItem()];
	await office.sync();
	const list = async () => (await app.inject("/notices")).json().items[0];
	const { id, ownershipDoubtful } = await list();
	expect(ownershipDoubtful).toBe(true);
	const detail = async () => (await app.inject(`/notices/${id}`)).json();
	expect((await detail()).ownershipDoubtful).toBe(true);
	expect((await listTool()).notices[0]).toMatchObject({
		ownershipDoubtful: true,
	});
	const readByAgent = () =>
		office.tool("get_court_notice").run(asAgent(office.ctx), { id });
	expect(await readByAgent()).toMatchObject({ ownershipDoubtful: true });

	// Quem vincula a um caso está dizendo que é do escritório.
	const owner = office.addCase({ cnjNumber: OTHER_CNJ, courtCode: "TRT3" });
	await app.inject({
		method: "PUT",
		url: `/notices/${id}/link`,
		payload: { caseId: owner.id },
	});
	expect((await list()).ownershipDoubtful).toBe(false);
	expect(await readByAgent()).toMatchObject({ ownershipDoubtful: false });
});

test("a trilha diz de que processo é a publicação", async () => {
	const { id, version } = await register();
	await post(`/notices/${id}/handle`, { version, dismiss: "nothing" });
	await register({ cnjNumber: null, text: "Publicação sem número." });
	const entries = await office.events("audit.entry_recorded");
	expect(
		entries.map(({ payload }) => (payload as { summary: string }).summary),
	).toEqual([
		"Publicação do processo 0000002-00.2026.5.03.0002 (TRT3) foi cadastrada à mão.",
		"Publicação do processo 0000002-00.2026.5.03.0002 (TRT3) foi marcada como tratada.",
		"Publicação do TRT3 foi cadastrada à mão.",
	]);
});
