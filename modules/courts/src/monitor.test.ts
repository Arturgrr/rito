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
		detail: "1 de 1 ainda não consultadas.",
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
		detail: expect.stringContaining("HTTP 503"),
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
	office.addCase();
	office.courts.items = [
		djenItem(),
		djenItem({ siglaTribunal: "?", numero_processo: CNJ, texto: 7 }),
	];
	await office.sync();
	const app = await createModuleTestApp(office.instance, () => office.ctx);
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
	const app = await createModuleTestApp(office.instance, () => office.ctx);
	expect(
		(await app.inject(`/datajud/${created.proceedings[0].id}`)).json(),
	).toMatchObject({
		found: true,
		movementCount: 3,
		sourceUpdatedAt: "2026-05-01T10:00:00.123Z",
	});
});

test("DataJud com partes sem resposta é falha, não processo inexistente", async () => {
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
	office.addCase();
	office.courts.items = [djenItem()];
	await office.sync();
	expect((await status("djen"))?.status).toBe("ok");
	expect(await status("datajud")).toMatchObject({
		status: "never_ran",
		detail: expect.stringContaining("DATAJUD_API_KEY"),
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
