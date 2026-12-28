import { createModuleTestApp } from "@rito/module-kit/testing";
import { afterAll, beforeAll, beforeEach, expect, test } from "vitest";
import {
	createOffice,
	createWorld,
	djenItem,
	djenLawyer,
	type Office,
	OTHER_CNJ,
	TODAY,
} from "../../testing/courts.ts";
import {
	allRead,
	BULK_TIMEOUT_MS,
	cursors,
	djenStatus,
	idsOf,
	oabOf,
	stored,
	targetView,
} from "../../testing/djen-probes.ts";

let database: Awaited<ReturnType<typeof createWorld>>["database"];
let office: Office;
beforeAll(async () => {
	({ database } = await createWorld());
});
beforeEach(() => {
	office = createOffice(database);
});
afterAll(() => database?.close());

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
	const [failed] = await cursors(office);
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
	expect(await allRead(office)).toBe(true);
});

async function coveredThrough() {
	const [row] = await database.asOwner<{ day: string }>(
		"select covered_through::text as day from docket.sync_cursors where tenant_id = $1",
		[office.ctx.tenantId],
	);
	return row?.day;
}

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
		expect((await stored(office)).sort()).toEqual(idsOf(before, after).sort());
		expect(await djenStatus(office)).toMatchObject({
			status: "failing",
			lastSuccessAt: null,
			detail: expect.stringContaining("10/06/2026"),
		});
		expect((await djenStatus(office))?.detail).not.toContain(
			String(httpStatus),
		);
		expect(await targetView(office)).toMatchObject({
			coveredFrom: "2026-03-17",
			coveredThrough: "2026-06-09",
			stuckDays: ["2026-06-10"],
		});

		// Publicação nova continua entrando enquanto o dia ruim dura.
		const fresh = onDay("2026-06-13");
		office.courts.items.push(fresh);
		await live(7);
		expect(await stored(office)).toContain(String(fresh.id));

		bad.active = false;
		await live(7);
		expect(await stored(office)).toContain(String(stuck.id));
		expect(await targetView(office)).toMatchObject({
			coveredThrough: "2026-06-16",
			stuckDays: [],
			lastError: null,
		});
		expect(await allRead(office)).toBe(true);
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
			expect(await stored(office)).toEqual(
				expect.arrayContaining(idsOf(mine, other)),
			);
			expect((await djenStatus(office))?.detail).toContain("10/06/2026");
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
		expect(await allRead(office)).toBe(true);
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
		expect(await stored(office)).toEqual(idsOf(yesterday));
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
	expect(await cursors(office)).toHaveLength(31);
	expect((await djenStatus(office))?.detail).toContain("31 de 31");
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
	expect((await targetView(office)).stuckDays).toEqual(["2026-06-10"]);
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
	expect(await stored(office)).toEqual(idsOf(old, recent));
	expect((await djenStatus(office))?.status).toBe("failing");
	expect(await coveredThrough()).toBeNull();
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
	const read = (await cursors(office)).filter((row) => row.last_success_at);
	expect(read).toHaveLength(6);
});

test("com o DJEN fora do ar, quem nem foi consultado é adiado, sem contar falha, e vai na frente depois", async () => {
	const cnj = (n: number) => `${String(n).padStart(7, "0")}0020268130001`;
	for (let n = 1; n <= 12; n++) office.addCase({ cnjNumber: cnj(n) });
	office.courts.intercept = () => new Response("", { status: 503 });
	await office.sync();
	const after = await cursors(office);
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
	expect((await djenStatus(office))?.detail).not.toContain("falha");
});

test("resposta que esconde publicação já conhecida é suspeita, até voltar ou alguém conferir", async () => {
	office.addCase();
	const items = [djenItem(), djenItem()];
	office.courts.items = [...items];
	await office.sync();

	office.courts.items = [];
	office.clock.advanceHours(13);
	await office.sync();
	expect(await djenStatus(office)).toMatchObject({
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
	expect((await djenStatus(office))?.status).toBe("failing");

	// Uma pessoa conferiu no tribunal: a publicação foi mesmo retirada.
	const app = await createModuleTestApp(office.routes, () => office.ctx);
	await app.inject({
		method: "POST",
		url: `/sync/problems/${problem?.id}/resolve`,
	});
	office.clock.advanceHours(1);
	await office.sync();
	expect(await allRead(office)).toBe(true);
});

test("a falta de uma publicação achada pela OAB também é suspeita", async () => {
	office.addOab();
	office.courts.items = [djenItem()];
	await office.sync();
	office.courts.items = [];
	office.clock.advanceHours(7);
	await office.sync();
	expect((await djenStatus(office))?.status).toBe("failing");
});
