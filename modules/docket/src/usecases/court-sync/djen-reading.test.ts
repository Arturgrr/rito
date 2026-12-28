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
	TODAY,
} from "../../testing/courts.ts";
import {
	allRead,
	BULK_TIMEOUT_MS,
	cursors,
	djenStatus,
	idsOf,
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
	expect(await allRead(office)).toBe(true);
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
	expect(await allRead(office)).toBe(true);

	// Depois de uma página cheia, a mesma recusa é falha.
	office.courts.items = Array.from({ length: 120 }, () => djenItem());
	office.clock.advanceHours(13);
	await office.sync();
	expect((await djenStatus(office))?.status).toBe("failing");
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
		expect(await allRead(office)).toBe(true);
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
	expect(await djenStatus(office)).toMatchObject({
		status: "failing",
		lastSuccessAt: null,
	});
	expect((await cursors(office))[0]?.covered_through).toBeNull();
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
		expect((await djenStatus(office))?.status).toBe("failing");
		const [cursor] = await cursors(office);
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
	expect((await djenStatus(office))?.status).toBe("failing");
}, 30_000);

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
	expect((await djenStatus(office))?.status).toBe("failing");
});

test("um registro ilegível não esconde os outros e fica pendente até alguém conferir", async () => {
	office.addCase();
	const broken = djenItem({ data_disponibilizacao: "amanhã" });
	office.courts.items = [djenItem(), broken, djenItem()];
	await office.sync();

	expect(await office.rows("notices")).toHaveLength(2);
	expect(await djenStatus(office)).toMatchObject({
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
	expect(await allRead(office)).toBe(true);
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
	expect(await stored(office)).toEqual(idsOf(a, b));
	expect(await allRead(office)).toBe(true);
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
	expect(await stored(office)).toEqual(idsOf(...items));
	expect((await djenStatus(office))?.status).toBe("failing");
	expect((await targetView(office)).coveredThrough).toBe("2026-06-14");

	office.courts.intercept = () => null;
	office.clock.advanceHours(1);
	await office.sync();
	expect(await djenStatus(office)).toMatchObject({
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
	expect((await djenStatus(office))?.status).toBe("failing");
	expect((await targetView(office)).coveredThrough).toBe("2026-06-14");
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
		expect((await djenStatus(office))?.status).toBe("failing");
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
		expect((await djenStatus(office))?.status).toBe("failing");
		expect((await targetView(office)).coveredThrough).toBe("2026-06-14");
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
	expect(await stored(office)).toEqual(idsOf(good));
	expect(await office.rows("sync_problems")).toHaveLength(1);

	// Página inteira ilegível: é falha, mas cada registro fica guardado.
	const strange = [1, 2, 3].map((id) => ({ id, novo: "formato" }));
	office.courts.intercept = () =>
		jsonResponse({ status: "success", count: 3, items: strange });
	office.clock.advanceHours(13);
	await office.sync();
	expect(await office.rows("sync_problems")).toHaveLength(4);
	expect((await cursors(office))[0]?.failures).toBe(1);
});

test("primeira leitura cobre 90 dias e diz desde quando foi lido", async () => {
	office.addCase();
	const old = djenItem({ data_disponibilizacao: "2026-03-20" });
	office.courts.items = [old];
	await office.sync();
	expect(await stored(office)).toEqual(idsOf(old));
	const app = await createModuleTestApp(office.routes, () => office.ctx);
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
		expect(await allRead(office)).toBe(true);

		broken = Number.POSITIVE_INFINITY;
		office.clock.advanceHours(13);
		await office.sync();
		expect((await djenStatus(office))?.status).toBe("failing");
	},
	BULK_TIMEOUT_MS,
);

test("número de comunicação enorme não bloqueia o alvo", async () => {
	office.addCase();
	office.courts.items = [djenItem({ numeroComunicacao: 9_000_000_000 })];
	await office.sync();
	expect(await allRead(office)).toBe(true);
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
		expect((await djenStatus(office))?.status).toBe("ok");
	},
	BULK_TIMEOUT_MS,
);
