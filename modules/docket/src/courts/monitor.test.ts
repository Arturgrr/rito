import { asAgent, createModuleTestApp } from "@rito/module-kit/testing";
import { afterAll, beforeAll, beforeEach, expect, test } from "vitest";
import {
	CNJ,
	createOffice,
	createWorld,
	datajudResponse,
	djenItem,
	jsonResponse,
	type Office,
} from "./testing/fakes.ts";

const KEY = "chave-secreta-de-teste";
let database: Awaited<ReturnType<typeof createWorld>>["database"];
let office: Office;
beforeAll(async () => {
	({ database } = await createWorld());
});
beforeEach(() => {
	office = createOffice(database, { datajudKey: KEY });
});
afterAll(() => database?.close());

const status = async (source: string) =>
	(await office.instance.api.syncStatus(office.ctx)).find(
		(row) => row.source === source,
	);
const watch = () => office.runJob("sync-watchdog");
const down = () => new Response("", { status: 503 });

const record = {
	numeroProcesso: CNJ,
	grau: "G1",
	classe: { codigo: 7, nome: "Procedimento Comum Cível" },
	orgaoJulgador: { codigo: 1, nome: "1ª Vara de Exemplo" },
	nivelSigilo: 0,
	dataHoraUltimaAtualizacao: "2026-05-01T10:00:00.123456Z",
	movimentos: [
		{ codigo: 26, nome: "Distribuição", dataHora: "20260105103000" },
		{
			codigo: 11010,
			nome: "Mero expediente",
			dataHora: "2026-02-10T00:00:00.000Z",
		},
		{
			codigo: 60,
			nome: "Expedição de documento",
			dataHora: "2026-03-01T14:55:23.378000Z",
			complementosTabelados: [
				{ nome: "Mandado", descricao: "tipo_de_documento" },
			],
		},
	],
};

test("situação muda conforme as consultas: nunca, em dia, atrasada, falhando e em dia", async () => {
	expect((await status("djen"))?.status).toBe("never_ran");
	office.addOab();
	expect(await status("djen")).toMatchObject({
		status: "never_ran",
		detail: "Falta consultar 1.",
	});
	await office.sync();
	expect(await status("djen")).toMatchObject({
		status: "ok",
		lastSuccessAt: "2026-06-15T15:00:00.000Z",
	});
	office.clock.advanceHours(14);
	expect((await status("djen"))?.status).toBe("late");
	office.courts.intercept = down;
	await office.sync();
	expect((await status("djen"))?.status).toBe("failing");
	office.courts.intercept = () => null;
	office.clock.advanceHours(1);
	await office.sync();
	expect((await status("djen"))?.status).toBe("ok");
});

test("avisa uma vez a falha que dura, e uma vez a volta", async () => {
	office.addOab();
	office.courts.intercept = down;
	await office.sync();
	await watch();
	expect(await office.events("courts.sync_failing")).toHaveLength(0);

	office.clock.advanceHours(3);
	await office.sync();
	await watch();
	await watch();
	const failing = await office.events("courts.sync_failing");
	expect(failing).toHaveLength(1);
	expect(failing[0]?.payload).toMatchObject({
		source: "djen",
		detail: expect.stringContaining("fora do ar ou com problema"),
	});

	office.courts.intercept = () => null;
	office.clock.advanceHours(3);
	await office.sync();
	await watch();
	await watch();
	expect(await office.events("courts.sync_recovered")).toHaveLength(1);
});

test("o vigia percebe OAB nova que nenhuma rotina consultou", async () => {
	office.addOab();
	await watch();
	expect(await office.events("courts.sync_failing")).toHaveLength(0);
	office.clock.advanceHours(14);
	await watch();
	const [event] = await office.events("courts.sync_failing");
	expect(event?.payload).toMatchObject({
		source: "djen",
		detail: expect.stringContaining("atrasadas"),
	});
});

test("OAB removida para de ser cobrada e, se voltar, retoma de onde parou", async () => {
	office.addOab();
	await office.sync();
	const [oab] = office.oabs.splice(0);
	office.clock.advanceHours(24 * 60);
	await office.sync();
	expect((await status("djen"))?.detail).toContain("cadastre a OAB");
	office.courts.calls.length = 0;
	if (oab) office.oabs.push(oab);
	await office.sync();
	expect(
		office.courts.calls[0]?.url.searchParams.get("dataDisponibilizacaoInicio"),
	).toBe("2026-06-08");
});

test("sincronizar agora não repete consulta recém-feita", async () => {
	office.addOab();
	await office.sync();
	const before = office.courts.calls.length;
	await office.sync({ force: true });
	expect(office.courts.calls).toHaveLength(before);
	office.clock.advanceHours(1);
	await office.sync({ force: true });
	expect(office.courts.calls.length).toBeGreaterThan(before);
});

test("tela mostra os alvos e deixa encerrar um registro ilegível conferido", async () => {
	office.addOab();
	office.addCase();
	office.courts.items = [
		djenItem(),
		djenItem({ siglaTribunal: "?", numero_processo: CNJ, texto: 7 }),
	];
	await office.sync();
	const app = await createModuleTestApp(
		office.instance.routes.courts,
		() => office.ctx,
	);
	const before = (await app.inject("/sync")).json();
	expect(before.targets).toContainEqual(
		expect.objectContaining({ source: "djen", key: CNJ, status: "ok" }),
	);
	expect(before.problems).toHaveLength(1);
	const resolved = await app.inject({
		method: "POST",
		url: `/sync/problems/${before.problems[0].id}/resolve`,
	});
	expect(resolved.statusCode).toBe(204);
	office.clock.advanceHours(13);
	await office.sync();
	const after = (await app.inject("/sync")).json();
	expect(after.problems).toEqual([]);
	expect(after.sources[0].status).toBe("ok");
});

test("DataJud grava andamentos uma vez, com datas certas, e diz a idade do dado", async () => {
	const created = office.addCase();
	office.courts.datajud = () => jsonResponse(datajudResponse([record]));
	await office.sync();
	office.clock.advanceHours(25);
	await office.sync();
	expect(office.movements.map((row) => row.occurredAt)).toEqual([
		"2026-01-05T13:30:00.000Z",
		"2026-02-10T03:00:00.000Z",
		"2026-03-01T14:55:23.378Z",
	]);
	expect(office.movements[2]?.detail).toBe("G1 · tipo de documento: Mandado");
	expect(await status("datajud")).toMatchObject({
		status: "ok",
		detail: expect.stringContaining("01/05/2026 (46 dias atrás)"),
	});
	const app = await createModuleTestApp(
		office.instance.routes.courts,
		() => office.ctx,
	);
	expect(
		(await app.inject(`/datajud/${created.proceedings[0].id}`)).json(),
	).toMatchObject({
		found: true,
		movementCount: 3,
		sourceUpdatedAt: "2026-05-01T10:00:00.123Z",
	});
});

test("DataJud com partes sem resposta é falha, não processo inexistente", async () => {
	office.addOab();
	office.addCase();
	office.courts.datajud = () =>
		jsonResponse(
			datajudResponse([], { _shards: { total: 6, successful: 0, failed: 6 } }),
		);
	await office.sync();
	expect((await status("datajud"))?.status).toBe("failing");
	expect((await status("djen"))?.status).toBe("ok");
	expect(await office.rows("datajud_snapshots")).toEqual([]);

	// Resposta parcial com dados: aproveita os andamentos, mas continua devendo.
	office.courts.datajud = () =>
		jsonResponse(datajudResponse([record], { timed_out: true }));
	office.clock.advanceHours(1);
	await office.sync();
	expect(office.movements).toHaveLength(3);
	expect((await status("datajud"))?.status).toBe("failing");
});

test("nível de sigilo do DataJud fecha o processo antes dos andamentos, uma vez", async () => {
	const { proceedings } = office.addCase();
	office.courts.datajud = () =>
		jsonResponse(datajudResponse([{ ...record, nivelSigilo: 1 }]));
	office.broken.sealing = true;
	await expect(office.sync()).rejects.toThrow("fechamento fora do ar");
	expect(office.movements).toEqual([]);
	expect((await status("datajud"))?.status).toBe("failing");

	office.broken.sealing = false;
	office.clock.advanceHours(1);
	await office.sync();
	expect(office.sealedByCourt).toEqual([proceedings[0].id]);
	expect(office.movements).toHaveLength(3);

	// Decisão posterior da pessoa não é desfeita pelo mesmo dado.
	proceedings[0].sealed = false;
	office.clock.advanceHours(25);
	await office.sync();
	expect(office.sealedByCourt).toHaveLength(1);
});

test("a chave do DataJud vai só no cabeçalho e não aparece na situação", async () => {
	office.addCase();
	office.courts.datajud = () => new Response("", { status: 401 });
	await office.sync();
	const call = office.courts.calls.find(({ url }) =>
		url.hostname.includes("datajud"),
	);
	expect(call?.url.pathname).toBe("/api_publica_tjmg/_search");
	expect(new Headers(call?.init?.headers).get("authorization")).toBe(
		`APIKey ${KEY}`,
	);
	expect(JSON.stringify(await status("datajud"))).not.toContain(KEY);
	expect(JSON.stringify(await office.rows("sync_cursors"))).not.toContain(KEY);
	expect(await status("datajud")).toMatchObject({
		status: "failing",
		detail: expect.stringContaining("recusou a chave"),
	});
});

test("sem chave do DataJud o DJEN funciona e a situação explica", async () => {
	office = createOffice(database);
	office.addOab();
	office.addCase();
	office.courts.items = [djenItem()];
	await office.sync();
	expect((await status("djen"))?.status).toBe("ok");
	expect(await status("datajud")).toMatchObject({
		status: "never_ran",
		detail: expect.stringContaining("desligada"),
	});
	expect(await office.instance.health?.()).toMatchObject({
		status: "ok",
		detail: expect.stringContaining("DATAJUD_API_KEY"),
	});
	office.clock.advanceHours(100);
	await office.sync();
	await watch();
	expect(await office.events("courts.sync_failing")).toHaveLength(0);
});

test("agente lê a situação, sem número de processo", async () => {
	office.addCase({ sealed: true });
	office.courts.intercept = down;
	await office.sync();
	const result = await office
		.tool("get_sync_status")
		.run(asAgent(office.ctx), {});
	expect(result).toMatchObject({ freshness: { reliable: false } });
	expect(JSON.stringify(result)).not.toContain(CNJ);
});

const failingEvents = async () =>
	(await office.events("courts.sync_failing")).map(
		({ payload }) => (payload as { detail: string }).detail,
	);
/** Anda no tempo rodando as rotinas de hora em hora. */
async function live(hours: number) {
	for (let hour = 0; hour < hours; hour++) {
		office.clock.advanceHours(1);
		await office.sync().catch(() => {});
		await watch().catch(() => {});
	}
}

test("aviso aberto por motivo menor não cala uma queda total", async () => {
	office = createOffice(database);
	office.addOab();
	office.addCase();
	office.courts.items = [djenItem({ data_disponibilizacao: "amanhã" })];
	await office.sync();
	await live(3);
	expect(await failingEvents()).toEqual([
		expect.stringContaining("conferir à mão"),
	]);
	office.courts.intercept = down;
	await live(16);
	const details = await failingEvents();
	expect(details).toHaveLength(2);
	expect(details[1]).toContain("Nenhuma consulta ao DJEN está funcionando");
	expect(await office.events("courts.sync_recovered")).toHaveLength(0);
});

test("falha que piora avisa de novo, e a que dura é lembrada uma vez por dia", async () => {
	office = createOffice(database);
	office.addOab();
	const cnj = (n: number) => `${String(n).padStart(7, "0")}0020268130001`;
	for (let n = 1; n <= 8; n++) office.addCase({ cnjNumber: cnj(n) });
	const refused = new Set([cnj(1)]);
	let oabRefused = false;
	office.courts.intercept = ({ url }) => {
		const number = url.searchParams.get("numeroProcesso");
		return (number ? refused.has(number) : oabRefused)
			? new Response("", { status: 400 })
			: null;
	};
	await office.sync();
	await live(20);
	expect(await failingEvents()).toEqual([
		expect.stringContaining("Parte dos processos"),
	]);
	await live(8);
	expect(await failingEvents()).toHaveLength(2);

	refused.add(cnj(2));
	await live(16);
	expect(await failingEvents()).toHaveLength(3);
	oabRefused = true;
	await live(10);
	const details = await failingEvents();
	expect(details).toHaveLength(4);
	expect(details[3]).toContain("consulta pela OAB");

	refused.clear();
	oabRefused = false;
	await live(14);
	expect(await office.events("courts.sync_recovered")).toHaveLength(1);
	expect(await failingEvents()).toHaveLength(4);
}, 60_000);

test("sem OAB cadastrada o DJEN não parece confiável, e o agente fica sabendo", async () => {
	office = createOffice(database);
	const app = await createModuleTestApp(
		office.instance.routes.courts,
		() => office.ctx,
	);
	const coverage = async () => (await app.inject("/sync")).json().coverage;
	expect(await coverage()).toBe("none");
	office.addCase();
	await office.sync();
	expect(await coverage()).toBe("proceedings_only");
	expect(await status("djen")).toMatchObject({
		status: "never_ran",
		detail: expect.stringContaining("Nenhuma OAB"),
	});
	const forAgent = () =>
		office.tool("get_sync_status").run(asAgent(office.ctx), {});
	expect(await forAgent()).toMatchObject({
		coverage: "proceedings_only",
		freshness: { reliable: false },
	});
	office.addOab();
	await office.sync();
	expect(await forAgent()).toMatchObject({
		coverage: "oab",
		freshness: { reliable: true },
	});
});

test("sem conseguir listar OABs ou processos, a situação não fica em dia", async () => {
	office = createOffice(database);
	office.addOab();
	await office.sync();
	expect((await status("djen"))?.status).toBe("ok");
	office.broken.identity = true;
	expect(await status("djen")).toMatchObject({
		status: "failing",
		detail: expect.stringContaining("quais OABs e processos"),
	});
	await live(3);
	expect(await failingEvents()).toHaveLength(1);
	office.broken.identity = false;
	await live(7);
	expect(await office.events("courts.sync_recovered")).toHaveLength(1);
});

test("registro ilegível já conferido volta a ser pendência se o conteúdo mudar", async () => {
	office = createOffice(database);
	office.addOab();
	const broken = djenItem({ data_disponibilizacao: "amanhã" });
	office.courts.items = [broken];
	await office.sync();
	const app = await createModuleTestApp(
		office.instance.routes.courts,
		() => office.ctx,
	);
	const problems = async () => (await app.inject("/sync")).json().problems;
	const [first] = await problems();
	await app.inject({
		method: "POST",
		url: `/sync/problems/${first.id}/resolve`,
	});
	office.clock.advanceHours(7);
	await office.sync();
	expect(await problems()).toEqual([]);
	broken.data_disponibilizacao = "depois de amanhã";
	office.clock.advanceHours(7);
	await office.sync();
	expect(await problems()).toMatchObject([
		{ kind: "unreadable", raw: expect.stringContaining("depois de") },
	]);
});

test("OAB que volta depois de meses não aparece em dia antes de ser consultada", async () => {
	office = createOffice(database);
	office.addOab();
	await office.sync();
	const [oab] = office.oabs.splice(0);
	office.clock.advanceHours(24 * 60);
	await office.runJob("schedule-sync");
	if (oab) office.oabs.push(oab);
	await office.runJob("schedule-sync");
	expect(await status("djen")).toMatchObject({
		status: "never_ran",
		lastSuccessAt: null,
	});
});

test("a pessoa não lê nome de variável de ambiente", async () => {
	office.addCase();
	office.courts.datajud = () => new Response("", { status: 401 });
	await office.sync();
	expect((await status("datajud"))?.detail).not.toContain("DATAJUD_API_KEY");
	office = createOffice(database);
	const off = await status("datajud");
	expect(off?.detail).toContain("desligada");
	expect(off?.detail).not.toContain("DATAJUD_API_KEY");
});
