import { createModuleTestApp } from "@rito/module-kit/testing";
import { afterAll, beforeAll, beforeEach, expect, test } from "vitest";
import {
	CNJ,
	createOffice,
	createWorld,
	djenItem,
	djenLawyer,
	jsonResponse,
	type Office,
	OTHER_CNJ,
	TODAY,
} from "./testing/fakes.ts";

/** Testes que gravam centenas de publicações, com a máquina ocupada por outros pacotes. */
const BULK_TIMEOUT_MS = 60_000;

let database: Awaited<ReturnType<typeof createWorld>>["database"];
let office: Office;
beforeAll(async () => {
	({ database } = await createWorld());
});
beforeEach(() => {
	office = createOffice(database);
});
afterAll(() => database?.close());

const cursors = () => office.rows("sync_cursors");
const djenStatus = async () =>
	(await office.instance.api.syncStatus(office.ctx)).find(
		({ source }) => source === "djen",
	);

/** Sem OAB cadastrada a fonte nunca fica "ok"; aqui interessa só se a consulta deu certo. */
const allRead = async () =>
	(await cursors()).every(
		(row) => row.failures === 0 && row.last_success_at !== null,
	);

test("grava a publicação, com texto limpo e datas, e avisa uma vez", async () => {
	office.addOab();
	const item = office.addCase();
	office.courts.items = [djenItem({ link: "javascript:alert(1)" })];
	await office.sync();
	await office.sync({ force: true });
	office.clock.advanceHours(7);
	await office.sync();

	const [notice, ...rest] = await office.rows("notices");
	expect(rest).toEqual([]);
	expect(notice).toMatchObject({
		court_code: "TJMG",
		cnj_number: CNJ,
		case_id: item.id,
		proceeding_id: item.proceedings[0].id,
		link: null,
	});
	expect(notice?.text).toMatch(/^Fica a parte intimada para manifestação/);
	const events = await office.events("courts.notice_received");
	expect(events).toHaveLength(1);
	expect(events[0]?.payload).toMatchObject({
		noticeId: notice?.id,
		caseId: item.id,
		availableOn: TODAY,
		publishedOn: "2026-06-16",
		republicationOf: null,
	});
});

test(
	"lê todas as páginas mesmo com `count` igual ao tamanho da página",
	async () => {
		office.addCase();
		office.courts.items = Array.from({ length: 250 }, () => djenItem());
		await office.sync();
		expect(await office.rows("notices")).toHaveLength(250);
		expect(
			office.courts.calls
				.map(({ url }) => url.searchParams.get("pagina"))
				.filter((page) => page !== "1"),
		).toEqual(["2", "3"]);
	},
	BULK_TIMEOUT_MS,
);

test("se o DJEN diminuir o tamanho da página, nada se perde", async () => {
	office.addCase();
	office.courts.pageLimit = 40;
	office.courts.items = Array.from({ length: 80 }, () => djenItem());
	await office.sync();
	expect(await office.rows("notices")).toHaveLength(80);
	expect(await allRead()).toBe(true);
});

test("a página 2 só confirma o fim de uma primeira página curta", async () => {
	office.addCase();
	office.courts.items = [djenItem()];
	const refuseSecond = (call: { url: URL }) =>
		call.url.searchParams.get("pagina") === "2"
			? new Response("", { status: 404 })
			: null;
	office.courts.intercept = refuseSecond;
	await office.sync();
	// Dez períodos na primeira vez; só o que trouxe algo pede confirmação.
	expect(office.courts.calls).toHaveLength(11);
	expect(await allRead()).toBe(true);

	// Depois de uma página cheia, a mesma recusa é falha.
	office.courts.items = Array.from({ length: 120 }, () => djenItem());
	office.clock.advanceHours(13);
	await office.sync();
	expect((await djenStatus())?.status).toBe("failing");
});

test("uma vez por dia relê 30 dias e acha publicação e cancelamento tardios", async () => {
	office.addOab();
	const old = djenItem({ data_disponibilizacao: "2026-05-20" });
	office.courts.items = [old];
	await office.sync();
	const late = djenItem({ data_disponibilizacao: "2026-05-21" });
	office.courts.items.push(late);
	old.ativo = false;
	const starts = () =>
		office.courts.calls.map(({ url }) =>
			url.searchParams.get("dataDisponibilizacaoInicio"),
		);

	// No mesmo dia, só os últimos 7.
	office.courts.calls.length = 0;
	office.clock.advanceHours(7);
	await office.sync();
	expect(new Set(starts())).toEqual(new Set(["2026-06-08"]));
	expect(await office.rows("notices")).toHaveLength(1);

	office.courts.calls.length = 0;
	office.clock.advanceHours(7);
	await office.sync();
	expect(new Set(starts())).toEqual(new Set(["2026-05-17"]));
	// Um período só, mais uma confirmação.
	expect(office.courts.calls).toHaveLength(2);
	const [cancelled, found] = await office.rows("notices");
	expect(cancelled?.status).toBe("cancelled");
	expect(found?.status).toBe("active");
});

test(
	"divide o período com publicações demais e não perde nenhuma",
	async () => {
		office.addCase();
		const days = ["2026-06-10", "2026-06-12"];
		office.courts.items = days.flatMap((data_disponibilizacao) =>
			Array.from({ length: 505 }, () => djenItem({ data_disponibilizacao })),
		);
		await office.sync();
		expect(await office.rows("notices")).toHaveLength(1_010);
		expect(await allRead()).toBe(true);
	},
	BULK_TIMEOUT_MS,
);

test("todas as chamadas passam por uma fila só, com pelo menos 3,5 s entre elas", async () => {
	office.addOab();
	office.addOab("54321", "João de Teste");
	office.addCase();
	await office.runJob("schedule-sync");
	await Promise.all(
		office.jobs.jobs.map(({ job, payload }) => office.runJob(job, payload)),
	);
	const times = office.courts.calls.map(({ at }) => at);
	expect(times.length).toBeGreaterThan(10);
	for (const [index, at] of times.entries()) {
		if (index > 0)
			expect(at - (times[index - 1] ?? 0)).toBeGreaterThanOrEqual(3_500);
	}
});

test("429 espera o que o DJEN pediu e continua", async () => {
	office.addCase();
	office.courts.items = [djenItem()];
	office.courts.intercept = (_call, index) =>
		index === 1
			? new Response("", { status: 429, headers: { "retry-after": "45" } })
			: null;
	await office.sync();
	const [first, second] = office.courts.calls;
	expect((second?.at ?? 0) - (first?.at ?? 0)).toBeGreaterThanOrEqual(45_000);
	expect(await office.rows("notices")).toHaveLength(1);
});

test("429 com espera longa vira falha visível, sem insistir", async () => {
	office.addCase();
	office.courts.intercept = () =>
		new Response("", { status: 429, headers: { "retry-after": "3600" } });
	await office.sync();
	expect(office.courts.calls).toHaveLength(1);
	expect(await djenStatus()).toMatchObject({
		status: "failing",
		lastSuccessAt: null,
	});
	expect((await cursors())[0]?.covered_through).toBeNull();
});

test.each([
	["formato novo", () => jsonResponse({ data: [] })],
	["itens fora da lista", () => jsonResponse({ status: "success", count: 0 })],
	[
		"página de erro com HTTP 200",
		() => new Response("<html>manutenção</html>"),
	],
	[
		"erro declarado",
		() => jsonResponse({ status: "error", count: 0, items: [] }),
	],
	[
		"menos do que informou",
		() => jsonResponse({ status: "success", count: 7, items: [] }),
	],
	[
		"tudo ilegível",
		() => jsonResponse({ status: "success", count: 3, items: [{}, {}, {}] }),
	],
])(
	"resposta estranha (%s) é falha, nunca zero publicações",
	async (_name, answer) => {
		office.addCase();
		office.courts.intercept = answer;
		await office.sync();
		expect((await djenStatus())?.status).toBe("failing");
		const [cursor] = await cursors();
		expect(cursor).toMatchObject({
			covered_through: null,
			last_success_at: null,
			failures: 1,
		});
	},
);

test("página cheia repetida é falha: a paginação não está funcionando", async () => {
	office.addCase();
	const items = Array.from({ length: 100 }, () => djenItem());
	office.courts.intercept = () =>
		jsonResponse({ status: "success", count: 100, items });
	await office.sync();
	expect((await djenStatus())?.status).toBe("failing");
});

test("filtro ignorado pelo DJEN é falha: não entra publicação de estranhos", async () => {
	office.addOab();
	const strangers = Array.from({ length: 5 }, () =>
		djenItem({
			destinatarioadvogados: [djenLawyer("FULANO EXEMPLAR", "777", "SP")],
		}),
	);
	office.courts.intercept = () =>
		jsonResponse({ status: "success", count: 5, items: strangers });
	await office.sync();
	expect(await office.rows("notices")).toEqual([]);
	expect((await djenStatus())?.status).toBe("failing");
});

test("um registro ilegível não esconde os outros e fica pendente até alguém conferir", async () => {
	office.addCase();
	const broken = djenItem({ data_disponibilizacao: "amanhã" });
	office.courts.items = [djenItem(), broken, djenItem()];
	await office.sync();

	expect(await office.rows("notices")).toHaveLength(2);
	expect(await djenStatus()).toMatchObject({
		status: "failing",
		detail: expect.stringContaining("1 registro(s)"),
	});
	const [problem] = await office.rows("sync_problems");
	expect(problem?.external_key).toBe(String(broken.id));

	// Quando o tribunal conserta o registro, ele entra e a pendência se encerra.
	broken.data_disponibilizacao = TODAY;
	office.clock.advanceHours(13);
	await office.sync();
	expect(await office.rows("notices")).toHaveLength(3);
	expect(await allRead()).toBe(true);
});

test("falha no meio mantém o que foi gravado e retoma do último período completo", async () => {
	office.addCase();
	const early = djenItem({ data_disponibilizacao: "2026-05-20" });
	office.courts.items = [early, djenItem()];
	let down = false;
	office.courts.intercept = ({ url }) => {
		down ||=
			(url.searchParams.get("dataDisponibilizacaoInicio") ?? "") >=
			"2026-05-26";
		return down ? new Response("", { status: 503 }) : null;
	};
	await office.sync();
	expect(await office.rows("notices")).toHaveLength(1);
	const [failed] = await cursors();
	expect(failed).toMatchObject({ last_success_at: null, failures: 1 });
	expect(failed?.failing_since).not.toBeNull();
	const covered = await coveredThrough();
	expect(covered).toBe("2026-05-25");
	// Queda de verdade: percebe logo e não sai marcando dia por dia.
	expect(failed?.stuck_days).toEqual([]);
	expect(office.courts.calls.length).toBeLessThan(20);

	office.courts.intercept = () => null;
	office.courts.calls.length = 0;
	office.clock.advanceHours(1);
	await office.sync();
	expect(
		office.courts.calls[0]?.url.searchParams.get("dataDisponibilizacaoInicio"),
	).toBe(TODAY);
	// Primeiro um dia novo, para saber se o DJEN voltou; depois continua de onde parou.
	expect(
		office.courts.calls
			.map(({ url }) => url.searchParams.get("dataDisponibilizacaoInicio"))
			.find((from) => from !== TODAY),
	).toBe("2026-05-18");
	expect(await office.rows("notices")).toHaveLength(2);
	expect(await coveredThrough()).toBe(TODAY);
	expect(await allRead()).toBe(true);
});

async function coveredThrough() {
	const [row] = await database.asOwner<{ day: string }>(
		"select covered_through::text as day from docket.sync_cursors where tenant_id = $1",
		[office.ctx.tenantId],
	);
	return row?.day;
}

test("a mesma comunicação por duas OABs e pelo processo vira uma publicação e um aviso", async () => {
	office.addOab();
	office.addOab("54321", "João de Teste");
	office.addCase();
	office.courts.items = [
		djenItem({
			destinatarioadvogados: [
				djenLawyer("MARIA DE TESTE", "12345", "MG"),
				djenLawyer("JOAO DE TESTE", "054321", "MG"),
			],
		}),
	];
	await office.runJob("schedule-sync");
	await Promise.all(
		office.jobs.jobs.map(({ job, payload }) => office.runJob(job, payload)),
	);
	expect(await office.rows("notices")).toHaveLength(1);
	expect(await office.events("courts.notice_received")).toHaveLength(1);
});

test("duas execuções do mesmo alvo ao mesmo tempo: só uma consulta", async () => {
	office.addCase();
	office.courts.items = [djenItem()];
	await office.runJob("schedule-sync");
	const [queued] = office.jobs.jobs;
	await Promise.all([
		office.runJob("sync-djen-target", queued?.payload),
		office.runJob("sync-djen-target", queued?.payload),
	]);
	expect(await office.rows("sync_runs")).toHaveLength(1);
	expect(await office.events("courts.notice_received")).toHaveLength(1);
});

test("OAB com letra acha a forma com hífen e marca como duvidosa a que veio sem letra", async () => {
	office.addOab("1053B", "Maria de Teste");
	const mine = djenItem({
		destinatarioadvogados: [djenLawyer("MARIA DE TESTE", "1053-B", "MG")],
	});
	const withoutLetter = djenItem({
		destinatarioadvogados: [djenLawyer("MARIA DE TESTE", "1053", "MG")],
	});
	const someoneElse = djenItem({
		destinatarioadvogados: [djenLawyer("FULANO EXEMPLAR", "1053", "MG")],
	});
	office.courts.items = [mine, withoutLetter, someoneElse];
	await office.sync();
	expect(await doubts()).toEqual({
		[mine.id]: false,
		[withoutLetter.id]: true,
		[someoneElse.id]: true,
	});
});

test("cópia igual do mesmo dia junta; texto igual em outro dia é republicação e avisa", async () => {
	office.addCase();
	const act = {
		texto: "Intimação da sentença.",
		link: "https://tribunal.example/doc/1",
	};
	office.courts.items = [
		djenItem({ ...act, data_disponibilizacao: "2026-06-08" }),
		djenItem({ ...act, data_disponibilizacao: "2026-06-08" }),
		djenItem({ ...act, data_disponibilizacao: "2026-06-12" }),
		// Mesmo texto genérico, outro documento: não é cópia.
		djenItem({
			...act,
			link: "https://tribunal.example/doc/2",
			data_disponibilizacao: "2026-06-12",
		}),
	];
	await office.sync();
	const [first, again, other, ...rest] = await office.rows("notices");
	expect(rest).toEqual([]);
	expect(await office.rows("notice_communications")).toHaveLength(4);
	expect(first?.republication_of).toBeNull();
	expect(again?.republication_of).toBe(first?.id);
	expect(other?.republication_of).toBe(first?.id);
	expect(await office.events("courts.notice_received")).toHaveLength(3);
});

test("retificação e cancelamento aparecem e devolvem a publicação para não tratada", async () => {
	office.addCase();
	const item = djenItem();
	office.courts.items = [item];
	await office.sync();
	const [before] = await office.rows("notices");
	await database.asOwner(
		"update docket.notices set handled_at = now(), handled_by = $2 where id = $1",
		[before?.id, crypto.randomUUID()],
	);

	item.texto = "Prazo corrigido para 5 dias.";
	office.clock.advanceHours(13);
	await office.sync();
	const [rectified] = await office.rows("notices");
	expect(rectified).toMatchObject({
		text: "Prazo corrigido para 5 dias.",
		handled_at: null,
		version: 2,
	});

	Object.assign(item, {
		ativo: false,
		data_cancelamento: "2026-06-16",
		motivo_cancelamento: "Publicada por engano",
	});
	office.clock.advanceHours(13);
	await office.sync();
	const [cancelled] = await office.rows("notices");
	expect(cancelled).toMatchObject({ status: "cancelled", version: 3 });
	const history = await office.rows("notice_history");
	expect(history.map((row) => row.action)).toEqual(["rectified", "cancelled"]);
	expect(history[0]?.previous).toMatchObject({
		text: expect.stringContaining("no prazo de 15 dias"),
	});
	expect(await office.events("courts.notice_received")).toHaveLength(1);

	Object.assign(item, { ativo: true, data_cancelamento: null });
	office.clock.advanceHours(13);
	await office.sync();
	const changes = await office.events("courts.notice_changed");
	expect(changes.map(({ payload }) => payload)).toMatchObject([
		{
			noticeId: before?.id,
			change: "rectified",
			reason: null,
			text: "Prazo corrigido para 5 dias.",
		},
		{ change: "cancelled", reason: "Publicada por engano" },
		{ change: "reactivated", availableOn: TODAY },
	]);
});

test("retificada e cancelada de uma vez sai num aviso só, com os dados novos", async () => {
	office.addCase();
	const item = djenItem();
	office.courts.items = [item];
	await office.sync();
	Object.assign(item, { ativo: false, texto: "Texto novo." });
	office.clock.advanceHours(13);
	await office.sync();
	const changes = await office.events("courts.notice_changed");
	expect(changes.map(({ payload }) => payload)).toMatchObject([
		{ change: "cancelled", text: "Texto novo." },
	]);
});

test("publicação que já chega cancelada aparece, mas só avisa se for reativada", async () => {
	office.addCase();
	const item = djenItem({ ativo: false });
	office.courts.items = [item];
	await office.sync();
	expect((await office.rows("notices"))[0]?.status).toBe("cancelled");
	expect(await office.events("courts.notice_received")).toHaveLength(0);
	item.ativo = true;
	office.clock.advanceHours(13);
	await office.sync();
	expect((await office.rows("notices"))[0]?.status).toBe("active");
	expect(await office.events("courts.notice_received")).toHaveLength(1);
	expect(await office.events("courts.notice_changed")).toHaveLength(0);
});

test("processo cadastrado depois recebe as publicações que já tinham chegado", async () => {
	office.addOab();
	office.courts.items = [djenItem()];
	await office.sync();
	expect((await office.rows("notices"))[0]?.case_id).toBeNull();

	const created = office.addCase({ monitored: false });
	await office.announceProceeding(created.id, created.proceedings[0]);
	expect((await office.rows("notices"))[0]).toMatchObject({
		case_id: created.id,
		proceeding_id: created.proceedings[0].id,
	});
	expect(office.jobs.jobs.at(-1)).toMatchObject({ job: "schedule-sync" });
});

test("processo que muda de caso leva as publicações, menos as que alguém vinculou a outro lugar", async () => {
	const before = office.addCase();
	const elsewhere = office.addCase({ cnjNumber: OTHER_CNJ });
	office.courts.items = [djenItem(), djenItem()];
	await office.sync();
	const [automatic, manual] = await office.rows("notices");
	await database.asOwner(
		"update docket.notices set case_id = $2, proceeding_id = null, linked_by = $3 where id = $1",
		[manual?.id, elsewhere.id, crypto.randomUUID()],
	);

	const after = office.addCase({ cnjNumber: "00000090020268130009" });
	const [proceeding] = before.proceedings.splice(0);
	if (!proceeding) throw new Error("sem processo");
	proceeding.caseId = after.id;
	after.proceedings.push(proceeding);
	await office.announceProceeding(after.id, proceeding);
	// Aviso antigo, entregue de novo fora de ordem: vale onde o processo está agora.
	await office.announceProceeding(before.id, proceeding);

	const rows = await office.rows("notices");
	const caseOf = (id: unknown) => rows.find((row) => row.id === id)?.case_id;
	expect(caseOf(automatic?.id)).toBe(after.id);
	expect(caseOf(manual?.id)).toBe(elsewhere.id);
});

test("módulos vizinhos fora do ar não fazem perder publicação", async () => {
	office.addOab();
	office.courts.items = [djenItem({ data_disponibilizacao: "2026-06-12" })];
	office.broken.cases = true;
	office.broken.deadlines = true;
	await expect(office.runJob("schedule-sync")).rejects.toThrow("cases");
	for (const { job, payload } of office.jobs.jobs) {
		await office.runJob(job, payload);
	}
	const [event] = await office.events("courts.notice_received");
	expect(event?.payload).toMatchObject({
		publishedOn: "2026-06-15",
		caseId: null,
	});
	const [notice] = await office.rows("notices");
	expect(notice?.date_warnings).toEqual([
		expect.stringContaining("sem o calendário do tribunal"),
	]);

	office.broken.cases = false;
	const created = office.addCase();
	await office.runJob("schedule-sync");
	expect((await office.rows("notices"))[0]?.case_id).toBe(created.id);
});

test("um escritório não vê publicação nem consulta de outro", async () => {
	office.addCase();
	office.courts.items = [djenItem()];
	await office.sync();
	const neighbour = createOffice(database);
	expect(
		await neighbour.instance.api.listUnhandledNotices(neighbour.ctx, 10),
	).toEqual([]);
	expect(await neighbour.instance.api.syncStatus(neighbour.ctx)).toMatchObject([
		{ source: "djen", status: "never_ran" },
		{ source: "datajud", status: "never_ran" },
	]);
	// A mesma comunicação pode existir nos dois.
	neighbour.addCase();
	neighbour.courts.items = office.courts.items;
	await neighbour.sync();
	expect(await neighbour.rows("notices")).toHaveLength(1);
	expect(await office.rows("notices")).toHaveLength(1);
});

const oabOf = (call: { url: URL }) => call.url.searchParams.get("numeroOab");
const stored = async () =>
	(await office.rows("notice_communications")).map((row) =>
		String(row.external_id),
	);
const idsOf = (...items: { id: number }[]) => items.map(({ id }) => String(id));

test("OAB com menos de 6 dígitos: o DJEN ignora o zero à esquerda e a consulta funciona", async () => {
	office.addOab("12345");
	office.courts.items = Array.from({ length: 5 }, () => djenItem());
	office.courts.items.push(
		djenItem({
			destinatarioadvogados: [djenLawyer("MARIA DE TESTE", "012345", "MG")],
		}),
	);
	await office.sync();
	expect(await office.rows("notices")).toHaveLength(6);
	expect(await cursors()).toMatchObject([{ failures: 0 }]);
	expect(new Set(office.courts.calls.map(oabOf))).toEqual(new Set(["12345"]));
});

const withLawyer = (name: string, oab: string, extra = {}) =>
	djenItem({
		destinatarioadvogados: [djenLawyer(name, oab, "MG")],
		...extra,
	});
/** Comunicação → "confira se é sua". */
async function doubts() {
	const notices = await office.rows("notices");
	const rows = await office.rows("notice_communications");
	return Object.fromEntries(
		rows.map((row) => [
			row.external_id,
			notices.find(({ id }) => id === row.notice_id)?.ownership_doubtful,
		]),
	);
}

test("nome que não bate ou letra que falta não descarta: entra com a marca de conferir", async () => {
	office.addOab("1234B", "Maria Lima");
	office.addOab("777", "Ana Lima");
	const noLetter = withLawyer("M. A. DE SOUZA", "1234");
	const prefixed = withLawyer("A. SOUZA", "MG777");
	const certain = withLawyer("ANA LIMA", "000777/MG");
	office.courts.items = [noLetter, prefixed, certain];
	// O DJEN pode achar por um índice diferente do que mostra.
	office.courts.intercept = ({ url }) =>
		url.searchParams.get("numeroOab") === "777" &&
		url.searchParams.get("dataDisponibilizacaoFim") === TODAY
			? jsonResponse({
					status: "success",
					count: 2,
					items:
						url.searchParams.get("pagina") === "1" ? [prefixed, certain] : [],
				})
			: null;
	await office.sync();
	expect(await doubts()).toEqual({
		[noLetter.id]: true,
		[prefixed.id]: true,
		[certain.id]: false,
	});
	expect(await office.rows("sync_problems")).toEqual([]);
});

test("a dúvida some quando outra consulta confirma que a publicação é do escritório", async () => {
	office.addOab("12345", "Joana Exemplo");
	const item = djenItem();
	office.courts.items = [item];
	await office.sync();
	expect(await doubts()).toEqual({ [item.id]: true });
	office.addCase();
	office.clock.advanceHours(7);
	await office.sync();
	expect(await doubts()).toEqual({ [item.id]: false });
});

test("só outra letra com outro nome fica de fora, e mesmo assim aparece para conferir", async () => {
	office.addOab("1053B", "Maria de Teste");
	office.courts.ignoresOabLetter = true;
	const mine = withLawyer("MARIA DE TESTE", "1053-B");
	const renamed = withLawyer("MARIA EXEMPLAR", "1053-A");
	const stranger = withLawyer("FULANO EXEMPLAR", "1053-A");
	office.courts.items = [mine, renamed, stranger];
	await office.sync();
	expect(await doubts()).toEqual({ [mine.id]: false, [renamed.id]: true });
	const app = await createModuleTestApp(
		office.instance.routes.courts,
		() => office.ctx,
	);
	const problems = async () => (await app.inject("/sync")).json().problems;
	const [problem, ...rest] = await problems();
	expect(rest).toEqual([]);
	expect(problem).toMatchObject({
		kind: "not_yours",
		externalKey: String(stranger.id),
		reason: expect.stringContaining("outra letra"),
		raw: expect.stringContaining("FULANO EXEMPLAR"),
	});
	expect((await cursors())[0]).toMatchObject({ failures: 0 });

	// Conferida, não volta.
	await app.inject({
		method: "POST",
		url: `/sync/problems/${problem.id}/resolve`,
	});
	office.clock.advanceHours(7);
	await office.sync();
	expect(await problems()).toEqual([]);
	expect((await djenStatus())?.status).toBe("ok");
});

test("publicação de outra advogada do escritório não vira pendência da primeira", async () => {
	office.addOab("1053B", "Maria de Teste");
	office.addOab("1053A", "Fulana Exemplar");
	office.courts.ignoresOabLetter = true;
	office.courts.items = [withLawyer("FULANA EXEMPLAR", "1053-A")];
	await office.sync();
	office.clock.advanceHours(7);
	await office.sync();
	office.clock.advanceHours(7);
	await office.sync();
	const open = (await office.rows("sync_problems")).filter(
		(row) => row.resolved_at === null,
	);
	expect(open).toEqual([]);
	expect(await office.rows("notices")).toHaveLength(1);
});

/** Troca a resposta da consulta que inclui hoje. */
const answerToday = (answer: (page: string) => Response | null) => {
	office.courts.intercept = ({ url }) =>
		url.searchParams.get("dataDisponibilizacaoFim") === TODAY
			? answer(url.searchParams.get("pagina") ?? "")
			: null;
};

test("registro repetido na mesma página não esconde nada nem é falha", async () => {
	office.addCase();
	const [a, b] = [djenItem(), djenItem()];
	office.courts.items = [a, b, b];
	await office.sync();
	expect(await stored()).toEqual(idsOf(a, b));
	expect(await allRead()).toBe(true);
});

test("menos registros do que o informado: grava os que vieram, falha, e não esquece se sumirem", async () => {
	office.addCase();
	const items = [djenItem(), djenItem()];
	answerToday((page) =>
		jsonResponse({
			status: "success",
			count: 3,
			items: page === "1" ? items : [],
		}),
	);
	await office.sync();
	expect(await stored()).toEqual(idsOf(...items));
	expect((await djenStatus())?.status).toBe("failing");
	expect((await targetView()).coveredThrough).toBe("2026-06-14");

	office.courts.intercept = () => null;
	office.clock.advanceHours(1);
	await office.sync();
	expect(await djenStatus()).toMatchObject({
		status: "failing",
		detail: expect.stringContaining("deixou de mostrar"),
	});
});

test("página 1 que promete mais e página 2 recusada é falha, nunca leitura completa", async () => {
	office.addCase();
	const items = Array.from({ length: 50 }, () => djenItem());
	answerToday((page) =>
		page === "1"
			? jsonResponse({ status: "success", count: 130, items })
			: new Response("", { status: 400 }),
	);
	await office.sync();
	expect(await office.rows("notices")).toHaveLength(50);
	expect((await djenStatus())?.status).toBe("failing");
	expect((await targetView()).coveredThrough).toBe("2026-06-14");
});

test(
	"página 2 que falha não descarta a página 1",
	async () => {
		office.addCase();
		office.courts.items = Array.from({ length: 120 }, () => djenItem());
		office.courts.intercept = ({ url }) =>
			url.searchParams.get("pagina") === "2"
				? new Response("", { status: 503 })
				: null;
		await office.sync();
		expect(await office.rows("notices")).toHaveLength(100);
		expect((await djenStatus())?.status).toBe("failing");
	},
	BULK_TIMEOUT_MS,
);

test(
	"página 2 que sempre repete parte da primeira: grava tudo o que veio e continua em falha",
	async () => {
		office.addCase();
		const items = Array.from({ length: 150 }, () => djenItem());
		answerToday((page) =>
			jsonResponse({
				status: "success",
				count: page === "1" ? 100 : 50,
				items: page === "1" ? items.slice(0, 100) : items.slice(80, 130),
			}),
		);
		await office.sync();
		expect(await office.rows("notices")).toHaveLength(130);
		expect((await djenStatus())?.status).toBe("failing");
		expect((await targetView()).coveredThrough).toBe("2026-06-14");
	},
	BULK_TIMEOUT_MS,
);

test("registros ilegíveis iguais e sem identificador não escondem os bons", async () => {
	office.addCase();
	const good = djenItem();
	const broken = { texto: "sem identificador" };
	office.courts.intercept = ({ url }) =>
		url.searchParams.get("dataDisponibilizacaoFim") === TODAY
			? jsonResponse({
					status: "success",
					count: 3,
					items:
						url.searchParams.get("pagina") === "1"
							? [good, broken, broken]
							: [],
				})
			: null;
	await office.sync();
	expect(await stored()).toEqual(idsOf(good));
	expect(await office.rows("sync_problems")).toHaveLength(1);

	// Página inteira ilegível: é falha, mas cada registro fica guardado.
	const strange = [1, 2, 3].map((id) => ({ id, novo: "formato" }));
	office.courts.intercept = () =>
		jsonResponse({ status: "success", count: 3, items: strange });
	office.clock.advanceHours(13);
	await office.sync();
	expect(await office.rows("sync_problems")).toHaveLength(4);
	expect((await cursors())[0]?.failures).toBe(1);
});

/** Toda consulta que inclui este dia falha, enquanto `active` for verdadeiro. */
function failOn(day: string, httpStatus: number) {
	const state = { active: true };
	office.courts.intercept = ({ url }) => {
		const from = url.searchParams.get("dataDisponibilizacaoInicio");
		const to = url.searchParams.get("dataDisponibilizacaoFim");
		const included = from && to && from <= day && day <= to;
		return state.active && included
			? new Response("", { status: httpStatus })
			: null;
	};
	return state;
}
const onDay = (data_disponibilizacao: string) =>
	djenItem({ data_disponibilizacao });
/** A rotina de verdade, a cada 15 minutos. */
async function live(hours: number, target = office) {
	const until = target.clock.now().getTime() + hours * 3_600_000;
	while (target.clock.now().getTime() < until) {
		await target.sync();
		target.clock.advanceHours(0.25);
	}
}
const targetView = async () => {
	const app = await createModuleTestApp(
		office.instance.routes.courts,
		() => office.ctx,
	);
	return (await app.inject("/sync")).json().targets[0];
};

test.each([400, 503])(
	"um dia que sempre falha (HTTP %i) não segura os outros dias",
	async (httpStatus) => {
		office.addOab();
		const [before, stuck, after] = [
			onDay("2026-06-09"),
			onDay("2026-06-10"),
			onDay("2026-06-12"),
		];
		office.courts.items = [before, stuck, after];
		const bad = failOn("2026-06-10", httpStatus);
		await live(1);
		expect((await stored()).sort()).toEqual(idsOf(before, after).sort());
		expect(await djenStatus()).toMatchObject({
			status: "failing",
			lastSuccessAt: null,
			detail: expect.stringContaining("10/06/2026"),
		});
		expect((await djenStatus())?.detail).not.toContain(String(httpStatus));
		expect(await targetView()).toMatchObject({
			coveredFrom: "2026-03-17",
			coveredThrough: "2026-06-09",
			stuckDays: ["2026-06-10"],
		});

		// Publicação nova continua entrando enquanto o dia ruim dura.
		const fresh = onDay("2026-06-13");
		office.courts.items.push(fresh);
		await live(7);
		expect(await stored()).toContain(String(fresh.id));

		bad.active = false;
		await live(7);
		expect(await stored()).toContain(String(stuck.id));
		expect(await targetView()).toMatchObject({
			coveredThrough: "2026-06-16",
			stuckDays: [],
			lastError: null,
		});
		expect(await allRead()).toBe(true);
	},
	BULK_TIMEOUT_MS,
);

test.each(["já em dia", "logo depois de uma queda total"])(
	"um dia com erro 500 em todas as consultas não para o DJEN (%s): as novas entram no mesmo dia",
	async (start) => {
		office.addOab();
		office.addCase();
		office.addCase({ cnjNumber: OTHER_CNJ });
		await live(1);
		if (start !== "já em dia") {
			office.courts.intercept = () => new Response("", { status: 500 });
			await live(8);
		}
		const bad = failOn("2026-06-10", 500);
		for (const date of ["2026-06-15", "2026-06-16", "2026-06-17"]) {
			const mine = onDay(date);
			const other = djenItem({
				data_disponibilizacao: date,
				numero_processo: OTHER_CNJ,
				destinatarioadvogados: [],
			});
			office.courts.items.push(mine, other);
			await live(13);
			expect(await stored()).toEqual(
				expect.arrayContaining(idsOf(mine, other)),
			);
			expect((await djenStatus())?.detail).toContain("10/06/2026");
			await live(11);
		}
		// Os três alvos estão sem este dia, mas não é verdade que nada funciona.
		await office.runJob("sync-watchdog");
		const [alert] = await office.events("courts.sync_failing");
		expect(alert?.payload).toMatchObject({
			detail: expect.not.stringContaining("Nenhuma consulta"),
		});
		bad.active = false;
		await live(13);
		expect(await allRead()).toBe(true);
	},
	BULK_TIMEOUT_MS,
);

test(
	"o dia de hoje com erro 500 depois de uma queda também não prende o disjuntor",
	async () => {
		office.addOab();
		office.addCase();
		await live(1);
		office.courts.intercept = () => new Response("", { status: 500 });
		await live(8);
		failOn(TODAY, 500);
		const yesterday = onDay("2026-06-14");
		office.courts.items = [yesterday];
		await live(3);
		expect(await stored()).toEqual(idsOf(yesterday));
	},
	BULK_TIMEOUT_MS,
);

test("um dia recusado para todos os alvos não triplica as consultas", async () => {
	const cnj = (n: number) => `${String(n).padStart(7, "0")}0020268130001`;
	const callsPerDay = async (broken: boolean) => {
		office = createOffice(database);
		office.addOab();
		for (let n = 1; n <= 30; n++) office.addCase({ cnjNumber: cnj(n) });
		await office.sync();
		office.clock.advanceHours(24);
		if (broken) failOn("2026-06-10", 400);
		const days: number[] = [];
		for (let day = 0; day < 3; day++) {
			office.courts.calls.length = 0;
			await live(24);
			days.push(office.courts.calls.length);
		}
		return days;
	};
	const normal = await callsPerDay(false);
	const broken = await callsPerDay(true);
	for (const [day, calls] of broken.entries()) {
		expect(calls / (normal[day] ?? 0)).toBeLessThan(3);
	}
	expect(await cursors()).toHaveLength(31);
	expect((await djenStatus())?.detail).toContain("31 de 31");
}, 120_000);

test("dia que era lido e deixou de responder não faz a publicação dele parecer sumida", async () => {
	office.addOab();
	const known = onDay("2026-06-10");
	office.courts.items = [known];
	await office.sync();
	failOn("2026-06-10", 400);
	office.clock.advanceHours(7);
	await office.sync();
	expect(await office.rows("sync_problems")).toEqual([]);
	expect((await targetView()).stuckDays).toEqual(["2026-06-10"]);
});

test("registro de OAB em formato estranho não vira publicação sumida", async () => {
	office.addCase();
	office.courts.items = [
		{ uf: null, number: "12345" },
		{ uf: "MG", number: "MG12345" },
		{ uf: "MG", number: "12345/MG" },
	].map(({ uf, number }) => {
		const item = djenItem();
		const [lawyer] = item.destinatarioadvogados;
		if (lawyer)
			Object.assign(lawyer.advogado, { numero_oab: number, uf_oab: uf });
		return item;
	});
	await office.sync();
	expect(await office.rows("notices")).toHaveLength(3);
	// A busca pela OAB nunca trouxe estas: não dá para dizer que sumiram.
	office.addOab();
	await office.sync();
	office.clock.advanceHours(7);
	await office.sync();
	expect(await office.rows("sync_problems")).toEqual([]);
	expect((await djenStatus())?.status).toBe("ok");
});

test("processo que sempre recebe 400 não multiplica as consultas ao procurar o dia ruim", async () => {
	office.addCase();
	office.courts.intercept = () => new Response("", { status: 400 });
	for (let hour = 0; hour < 5; hour++) {
		office.courts.calls.length = 0;
		await office.sync();
		office.clock.advanceHours(3);
	}
	expect(office.courts.calls.length).toBeLessThanOrEqual(40);
});

test("OAB com letra: forma que o DJEN não aceita não derruba as outras", async () => {
	office.addOab("1053B", "Maria de Teste");
	const mine = djenItem({
		destinatarioadvogados: [djenLawyer("MARIA DE TESTE", "1053-B", "MG")],
	});
	office.courts.items = [mine];
	office.courts.intercept = (call) =>
		oabOf(call) === "1053B" ? new Response("", { status: 400 }) : null;
	await office.sync();
	expect(await stored()).toEqual(idsOf(mine));
	expect((await djenStatus())?.status).toBe("ok");
});

test("uma consulta ou um período com falha não descarta o que os outros trouxeram", async () => {
	office.addOab("1053B", "Maria de Teste");
	const old = djenItem({
		data_disponibilizacao: "2026-05-20",
		destinatarioadvogados: [djenLawyer("MARIA DE TESTE", "1053-B", "MG")],
	});
	const recent = djenItem({
		destinatarioadvogados: [djenLawyer("MARIA DE TESTE", "1053-B", "MG")],
	});
	office.courts.items = [old, recent];
	office.courts.intercept = (call) =>
		oabOf(call) === "1053" ? new Response("", { status: 400 }) : null;
	await office.sync();
	expect(await stored()).toEqual(idsOf(old, recent));
	expect((await djenStatus())?.status).toBe("failing");
	expect(await coveredThrough()).toBeNull();
});

test("primeira leitura cobre 90 dias e diz desde quando foi lido", async () => {
	office.addCase();
	const old = djenItem({ data_disponibilizacao: "2026-03-20" });
	office.courts.items = [old];
	await office.sync();
	expect(await stored()).toEqual(idsOf(old));
	const app = await createModuleTestApp(
		office.instance.routes.courts,
		() => office.ctx,
	);
	const target = () =>
		app.inject("/sync").then((response) => response.json().targets[0]);
	expect(await target()).toMatchObject({
		coveredFrom: "2026-03-17",
		coveredThrough: TODAY,
	});
	office.clock.advanceHours(25);
	await office.sync();
	expect((await target()).coveredFrom).toBe("2026-03-17");
});

test("processos que sempre recebem 400 não impedem a consulta dos outros", async () => {
	const cnj = (n: number) => `${String(n).padStart(7, "0")}0020268130001`;
	for (let n = 1; n <= 12; n++) office.addCase({ cnjNumber: cnj(n) });
	const refused = new Set([1, 2, 3, 4, 5, 6].map(cnj));
	office.courts.intercept = ({ url }) =>
		refused.has(url.searchParams.get("numeroProcesso") ?? "")
			? new Response("", { status: 400 })
			: null;
	await office.sync();
	const read = (await cursors()).filter((row) => row.last_success_at);
	expect(read).toHaveLength(6);
});

test("com o DJEN fora do ar, quem nem foi consultado é adiado, sem contar falha, e vai na frente depois", async () => {
	const cnj = (n: number) => `${String(n).padStart(7, "0")}0020268130001`;
	for (let n = 1; n <= 12; n++) office.addCase({ cnjNumber: cnj(n) });
	office.courts.intercept = () => new Response("", { status: 503 });
	await office.sync();
	const after = await cursors();
	const failed = after.filter((row) => row.failures === 1);
	const postponed = after.filter((row) => row.failures === 0);
	expect(failed.length).toBeGreaterThan(0);
	expect(failed.length).toBeLessThanOrEqual(5);
	expect(postponed).toHaveLength(12 - failed.length);
	for (const row of postponed) {
		expect(row).toMatchObject({ failing_since: null, last_attempt_at: null });
	}
	office.courts.intercept = () => null;
	office.courts.calls.length = 0;
	office.clock.advanceHours(1);
	await office.sync();
	const order = office.courts.calls.map(({ url }) =>
		url.searchParams.get("numeroProcesso"),
	);
	expect(new Set(order.slice(0, postponed.length * 10))).toEqual(
		new Set(postponed.map((row) => row.target_key)),
	);
	expect((await djenStatus())?.detail).not.toContain("falha");
});

test(
	"página que repete parte da anterior é relida; se persistir, não conta como completa",
	async () => {
		office.addCase();
		const items = Array.from({ length: 150 }, () => djenItem());
		office.courts.items = items;
		const unstable = [...items.slice(80, 100), ...items.slice(100, 130)];
		let broken = 1;
		office.courts.intercept = ({ url }) => {
			if (url.searchParams.get("pagina") !== "2" || broken === 0) return null;
			broken -= 1;
			return jsonResponse({
				status: "success",
				count: unstable.length,
				items: unstable,
			});
		};
		await office.sync();
		expect(await office.rows("notices")).toHaveLength(150);
		expect(await allRead()).toBe(true);

		broken = Number.POSITIVE_INFINITY;
		office.clock.advanceHours(13);
		await office.sync();
		expect((await djenStatus())?.status).toBe("failing");
	},
	BULK_TIMEOUT_MS,
);

test("resposta que esconde publicação já conhecida é suspeita, até voltar ou alguém conferir", async () => {
	office.addCase();
	const items = [djenItem(), djenItem()];
	office.courts.items = [...items];
	await office.sync();

	office.courts.items = [];
	office.clock.advanceHours(13);
	await office.sync();
	expect(await djenStatus()).toMatchObject({
		status: "failing",
		detail: expect.stringContaining("deixou de mostrar"),
	});
	expect(await office.rows("sync_problems")).toHaveLength(2);

	office.courts.items = [items[0]];
	office.clock.advanceHours(1);
	await office.sync();
	const [problem, ...rest] = await office.rows("sync_problems");
	expect(rest).toEqual([]);
	expect(problem).toMatchObject({
		kind: "missing",
		external_key: String(items[1]?.id),
	});
	expect((await djenStatus())?.status).toBe("failing");

	// Uma pessoa conferiu no tribunal: a publicação foi mesmo retirada.
	const app = await createModuleTestApp(
		office.instance.routes.courts,
		() => office.ctx,
	);
	await app.inject({
		method: "POST",
		url: `/sync/problems/${problem?.id}/resolve`,
	});
	office.clock.advanceHours(1);
	await office.sync();
	expect(await allRead()).toBe(true);
});

test("a falta de uma publicação achada pela OAB também é suspeita", async () => {
	office.addOab();
	office.courts.items = [djenItem()];
	await office.sync();
	office.courts.items = [];
	office.clock.advanceHours(7);
	await office.sync();
	expect((await djenStatus())?.status).toBe("failing");
});

test("texto genérico igual no mesmo dia só é cópia se documento, órgão e link também forem", async () => {
	office.addCase();
	const act = { texto: "Vista às partes." };
	office.courts.items = [
		djenItem(act),
		djenItem({ ...act, tipoDocumento: "Sentença" }),
		djenItem({ ...act, nomeOrgao: "2ª Vara Cível da Comarca de Exemplo" }),
		djenItem({ ...act, link: "https://tribunal.example/doc/1" }),
		djenItem(act),
	];
	await office.sync();
	expect(await office.rows("notices")).toHaveLength(4);
	expect(await office.events("courts.notice_received")).toHaveLength(4);
});

test("cópia que chega depois de tratada devolve a publicação para não tratada", async () => {
	office.addCase();
	const act = { texto: "Vista às partes." };
	office.courts.items = [djenItem(act)];
	await office.sync();
	await database.asOwner(
		"update docket.notices set handled_at = now(), handled_by = $2 where tenant_id = $1",
		[office.ctx.tenantId, crypto.randomUUID()],
	);
	office.courts.items.push(djenItem(act));
	office.clock.advanceHours(13);
	await office.sync();
	expect(await office.rows("notices")).toMatchObject([
		{ handled_at: null, version: 2 },
	]);
	expect(await office.rows("notice_history")).toMatchObject([
		{ action: "copy_received" },
	]);
	expect(await office.events("courts.notice_received")).toHaveLength(1);
	const changed = await office.events("courts.notice_changed");
	expect(changed.map(({ payload }) => payload)).toEqual([
		expect.objectContaining({
			change: "rectified",
			reason: expect.stringContaining("outra cópia"),
		}),
	]);
});

test("número de comunicação enorme não bloqueia o alvo", async () => {
	office.addCase();
	office.courts.items = [djenItem({ numeroComunicacao: 9_000_000_000 })];
	await office.sync();
	expect(await allRead()).toBe(true);
	expect(await office.rows("notices")).toHaveLength(1);
});

test(
	"`count` no teto não faz a consulta falhar",
	async () => {
		office.addOab();
		office.courts.cappedCount = true;
		office.courts.items = Array.from({ length: 130 }, () => djenItem());
		await office.sync();
		expect(await office.rows("notices")).toHaveLength(130);
		expect((await djenStatus())?.status).toBe("ok");
	},
	BULK_TIMEOUT_MS,
);

test("tribunal que troca o número do processo desfaz o vínculo feito por pessoa", async () => {
	const first = office.addCase();
	const item = djenItem();
	office.courts.items = [item];
	await office.sync();
	await database.asOwner(
		"update docket.notices set linked_by = $2 where tenant_id = $1",
		[office.ctx.tenantId, crypto.randomUUID()],
	);
	office.oabs.length = 0;
	office.addOab();
	item.numero_processo = OTHER_CNJ;
	office.clock.advanceHours(13);
	await office.sync();
	expect((await office.rows("notices"))[0]).toMatchObject({
		cnj_number: OTHER_CNJ,
		case_id: null,
		proceeding_id: null,
		linked_by: null,
	});
	const history = await office.rows("notice_history");
	expect(history.map((row) => row.action)).toEqual(["rectified", "unlinked"]);
	const [linked] = await office.events("courts.notice_linked");
	expect(linked?.payload).toMatchObject({
		caseId: null,
		proceedingId: null,
		chosenByPerson: false,
	});
	expect(first.id).toBeTruthy();
});

test("ligar tarde, sozinho, avisa os outros módulos uma vez", async () => {
	office.addOab();
	office.courts.items = [djenItem()];
	await office.sync();
	const created = office.addCase();
	await office.announceProceeding(created.id, created.proceedings[0]);
	await office.runJob("schedule-sync");
	const [notice] = await office.rows("notices");
	const events = await office.events("courts.notice_linked");
	expect(events.map(({ payload }) => payload)).toEqual([
		{
			noticeId: notice?.id,
			caseId: created.id,
			proceedingId: created.proceedings[0].id,
			chosenByPerson: false,
			secret: false,
		},
	]);
});

test("cancelada que alguém tratou e o tribunal alterou volta com aviso", async () => {
	office.addCase();
	const item = djenItem({ ativo: false });
	office.courts.items = [item];
	await office.sync();
	expect(await office.events("courts.notice_received")).toEqual([]);
	await database.asOwner(
		"update docket.notices set handled_at = now(), handled_by = $2 where tenant_id = $1",
		[office.ctx.tenantId, crypto.randomUUID()],
	);
	item.texto = "Texto alterado pelo tribunal.";
	office.clock.advanceHours(13);
	await office.sync();
	expect(await office.rows("notices")).toMatchObject([
		{ handled_at: null, status: "cancelled" },
	]);
	const [changed, ...rest] = await office.events("courts.notice_changed");
	expect(rest).toEqual([]);
	expect(changed?.payload).toMatchObject({ change: "cancelled" });
});

test("escolha de uma pessoa deixa de valer se o número do processo muda, mesmo sem mudar o caso", async () => {
	office.addOab();
	const item = djenItem();
	office.courts.items = [item];
	await office.sync();
	// A pessoa decidiu "sem caso".
	const app = await createModuleTestApp(
		office.instance.routes.courts,
		() => office.ctx,
	);
	const [notice] = await office.rows("notices");
	await app.inject({
		method: "PUT",
		url: `/notices/${notice?.id}/link`,
		payload: { caseId: null },
	});
	item.numero_processo = OTHER_CNJ;
	office.clock.advanceHours(7);
	await office.sync();
	const events = await office.events("courts.notice_linked");
	expect(events.map(({ payload }) => payload)).toMatchObject([
		{ caseId: null, chosenByPerson: true },
		{ caseId: null, chosenByPerson: false },
	]);
	// O processo do número novo, cadastrado depois, já pode ser vinculado sozinho.
	const created = office.addCase({ cnjNumber: OTHER_CNJ });
	await office.runJob("schedule-sync");
	expect((await office.rows("notices"))[0]?.case_id).toBe(created.id);
});

test("segredo aparece nos avisos, inclusive quando só uma cópia posterior o traz", async () => {
	office.addCase();
	const act = { texto: "Vista às partes." };
	office.courts.items = [djenItem(act)];
	await office.sync();
	const secrets = async (name: string) =>
		(await office.events(name)).map(
			({ payload }) => (payload as { secret: boolean }).secret,
		);
	expect(await secrets("courts.notice_received")).toEqual([false]);

	const copy = {
		...act,
		destinatarios: [{ comunicacao_id: 1, nome: "SIGILO", polo: "A" }],
	};
	office.courts.items.push(djenItem(copy));
	office.clock.advanceHours(13);
	await office.sync();
	expect(await secrets("courts.notice_changed")).toEqual([true]);

	// Outra cópia em segredo não é novidade.
	office.courts.items.push(djenItem(copy));
	office.clock.advanceHours(13);
	await office.sync();
	expect(await secrets("courts.notice_changed")).toEqual([true]);

	const other = djenItem({ texto: "Segredo de Justiça. Outro ato." });
	office.courts.items.push(other);
	office.clock.advanceHours(13);
	await office.sync();
	expect(await secrets("courts.notice_received")).toEqual([false, true]);
	other.texto = "Segredo de Justiça. Outro ato, retificado.";
	office.clock.advanceHours(13);
	await office.sync();
	expect(await secrets("courts.notice_changed")).toEqual([true, true]);
});

test("vínculo avisa que a publicação é secreta", async () => {
	office.addOab();
	office.courts.items = [djenItem({ texto: "Segredo de Justiça. Ato." })];
	await office.sync();
	office.addCase();
	await office.runJob("schedule-sync");
	const [linked] = await office.events("courts.notice_linked");
	expect(linked?.payload).toMatchObject({
		secret: true,
		chosenByPerson: false,
	});
});
