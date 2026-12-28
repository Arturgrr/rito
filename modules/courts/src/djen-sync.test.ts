import { afterAll, beforeAll, beforeEach, expect, test } from "vitest";
import {
	CNJ,
	createOffice,
	createWorld,
	djenItem,
	djenLawyer,
	jsonResponse,
	type Office,
	TODAY,
} from "./testing/fakes.ts";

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

test("lê todas as páginas mesmo com `count` igual ao tamanho da página", async () => {
	office.addCase();
	office.courts.items = Array.from({ length: 250 }, () => djenItem());
	await office.sync();
	expect(await office.rows("notices")).toHaveLength(250);
	expect(
		office.courts.calls
			.map(({ url }) => url.searchParams.get("pagina"))
			.filter((page) => page !== "1"),
	).toEqual(["2", "3"]);
});

test("divide o período com publicações demais e não perde nenhuma", async () => {
	office.addCase();
	const days = ["2026-06-10", "2026-06-11", "2026-06-12"];
	office.courts.items = days.flatMap((data_disponibilizacao) =>
		Array.from({ length: 420 }, () => djenItem({ data_disponibilizacao })),
	);
	await office.sync();
	expect(await office.rows("notices")).toHaveLength(1_260);
	expect((await djenStatus())?.status).toBe("ok");
});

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
	expect((await djenStatus())?.status).toBe("ok");
});

test("falha no meio mantém o que foi gravado e retoma do último período completo", async () => {
	office.addCase();
	const early = djenItem({ data_disponibilizacao: "2026-05-20" });
	office.courts.items = [early, djenItem()];
	office.courts.intercept = (call) =>
		(call.url.searchParams.get("dataDisponibilizacaoInicio") ?? "") >=
		"2026-05-26"
			? new Response("", { status: 503 })
			: null;
	await office.sync();
	expect(await office.rows("notices")).toHaveLength(1);
	const [failed] = await cursors();
	expect(failed).toMatchObject({ last_success_at: null, failures: 1 });
	expect(failed?.failing_since).not.toBeNull();
	const covered = await coveredThrough();
	expect(covered).toBe("2026-05-25");

	office.courts.intercept = () => null;
	office.courts.calls.length = 0;
	office.clock.advanceHours(1);
	await office.sync();
	expect(
		office.courts.calls[0]?.url.searchParams.get("dataDisponibilizacaoInicio"),
	).toBe("2026-05-18");
	expect(await office.rows("notices")).toHaveLength(2);
	expect(await coveredThrough()).toBe(TODAY);
	expect((await djenStatus())?.status).toBe("ok");
});

async function coveredThrough() {
	const [row] = await database.asOwner<{ day: string }>(
		"select covered_through::text as day from courts.sync_cursors where tenant_id = $1",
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

test("OAB com letra acha a forma com hífen e não traz o xará de número", async () => {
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
	const stored = await office.rows("notice_communications");
	expect(stored.map((row) => row.external_id).sort()).toEqual(
		[mine, withoutLetter].map(({ id }) => String(id)).sort(),
	);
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
		"update courts.notices set handled_at = now(), handled_by = $2 where id = $1",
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
});

test("processo cadastrado depois recebe as publicações que já tinham chegado", async () => {
	office.addOab();
	office.courts.items = [djenItem()];
	await office.sync();
	expect((await office.rows("notices"))[0]?.case_id).toBeNull();

	const created = office.addCase({ monitored: false });
	const subscription = office.instance.subscriptions?.find(
		({ event }) => event.name === "cases.proceeding_registered",
	);
	const event = {
		id: crypto.randomUUID(),
		name: "cases.proceeding_registered",
		tenantId: office.ctx.tenantId,
		occurredAt: new Date().toISOString(),
		actor: office.ctx.actor,
		payload: {
			proceedingId: created.proceedings[0].id,
			caseId: created.id,
			cnjNumber: CNJ,
			courtCode: "TJMG",
		},
	};
	await subscription?.handle(office.ctx, event);
	expect((await office.rows("notices"))[0]).toMatchObject({
		case_id: created.id,
		proceeding_id: created.proceedings[0].id,
	});
	expect(office.jobs.jobs.at(-1)).toMatchObject({ job: "schedule-sync" });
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
