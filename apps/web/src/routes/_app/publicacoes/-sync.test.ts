import { describe, expect, test } from "vitest";
import type { SyncOverview } from "./-queries.ts";
import {
	parseLeftOut,
	parseMissing,
	summarizeSync,
	targetStatus,
} from "./-sync.ts";

const now = new Date("2027-01-04T18:00:00Z");
const success = "2027-01-04T17:30:00Z";

type Status = SyncOverview["sources"][number]["status"];

function overview({
	status,
	lastSuccessAt = success,
	targets = [status],
	unread = 0,
	missing = 0,
	coverage = "oab",
	coveredFrom = ["2026-12-01"],
	stuckDays = [],
	lastError = null,
}: {
	status: Status;
	lastSuccessAt?: string | null;
	targets?: Status[];
	unread?: number;
	missing?: number;
	coverage?: SyncOverview["coverage"];
	coveredFrom?: (string | null)[];
	stuckDays?: string[];
	lastError?: string | null;
}): SyncOverview {
	const problem = (kind: "unreadable" | "missing", index: number) => ({
		id: `${kind}${index}`,
		source: "djen" as const,
		kind,
		externalKey: `${index}`,
		reason: "Sem data.",
		raw: "{}",
		foundAt: success,
	});
	return {
		coverage,
		sources: [
			{ source: "djen", status, lastSuccessAt, detail: "Explicação." },
			{
				source: "datajud",
				status: "failing",
				lastSuccessAt: null,
				detail: null,
			},
		],
		targets: targets.map((target, index) => ({
			id: `${index}`,
			source: "djen" as const,
			kind: "oab" as const,
			key: `MG:${index}`,
			status: target,
			coveredFrom: coveredFrom[index] ?? null,
			coveredThrough: null,
			lastAttemptAt: null,
			lastSuccessAt,
			failingSince: null,
			nextAttemptAt: success,
			lastError,
			stuckDays,
		})),
		problems: [
			...Array.from({ length: unread }, (_, i) => problem("unreadable", i)),
			...Array.from({ length: missing }, (_, i) => problem("missing", i)),
		],
	};
}

describe("situação do DJEN", () => {
	test("tudo certo: diz a hora e não depende do DataJud", () => {
		expect(summarizeSync(overview({ status: "ok" }), now)).toMatchObject({
			reliable: true,
			title: "DJEN consultado hoje às 14:30, sem falhas",
			message: "Lido desde 01/12/2026.",
		});
	});

	test("com duas OABs, só está tudo lido desde a que começou depois", () => {
		const both = (coveredFrom: (string | null)[]) =>
			summarizeSync(
				overview({ status: "ok", targets: ["ok", "ok"], coveredFrom }),
				now,
			).message;
		expect(both(["2026-12-10", "2026-12-01"])).toBe("Lido desde 10/12/2026.");
		expect(both(["2026-12-10", null])).toBeNull();
	});

	test.each<Status>(["late", "failing", "never_ran"])(
		"%s nunca é confiável e avisa que pode faltar publicação",
		(status) => {
			const summary = summarizeSync(overview({ status }), now);
			expect(summary.reliable).toBe(false);
			expect(summary.message).toContain("Pode haver publicação nova");
		},
	);

	test("atraso diz desde quando", () => {
		const summary = summarizeSync(
			overview({ status: "late", lastSuccessAt: "2027-01-02T12:00:00Z" }),
			now,
		);
		expect(summary.title).toBe(
			"Última consulta completa ao DJEN: em 02/01/2027 às 09:00",
		);
	});

	test("ok sem hora de sucesso não conta como consultado", () => {
		expect(
			summarizeSync(overview({ status: "ok", lastSuccessAt: null }), now)
				.reliable,
		).toBe(false);
	});

	test("ok com sucesso antigo não vira tudo certo", () => {
		const summary = summarizeSync(
			overview({ status: "ok", lastSuccessAt: "2027-01-01T12:00:00Z" }),
			now,
		);
		expect(summary).toMatchObject({ reliable: false, fix: "sync" });
		expect(summary.title).toContain("Última consulta completa ao DJEN");
	});

	test.each(["none", "proceedings_only"] as const)(
		"sem OAB cadastrada (%s) nunca é tudo certo e pede o cadastro",
		(coverage) => {
			for (const status of ["ok", "never_ran", "failing"] as const) {
				expect(
					summarizeSync(overview({ status, coverage }), now),
				).toMatchObject({ reliable: false, fix: "register-oab" });
			}
		},
	);

	test("publicação que sumiu do DJEN não é chamada de ilegível", () => {
		const title = (counts: { unread?: number; missing: number }) =>
			summarizeSync(
				overview({ status: "failing", targets: ["ok"], ...counts }),
				now,
			).title;
		expect(title({ missing: 1 })).toBe("1 publicação sumiu do DJEN");
		expect(title({ missing: 1, unread: 2 })).toBe(
			"3 publicações do DJEN para conferir",
		);
	});

	test("publicação que não deu para ler derruba a confiança", () => {
		expect(
			summarizeSync(overview({ status: "ok", unread: 1 }), now),
		).toMatchObject({
			reliable: false,
			title: "1 publicação do DJEN não pôde ser lida",
			fix: "read-details",
		});
		expect(
			summarizeSync(
				overview({ status: "failing", targets: ["ok"], unread: 2 }),
				now,
			).title,
		).toBe("2 publicações do DJEN não puderam ser lidas");
	});

	test("falha de consulta vem antes do registro por conferir, que é o que destrava", () => {
		const summary = summarizeSync(
			overview({ status: "failing", targets: ["failing"], missing: 1 }),
			now,
		);
		expect(summary.title).toContain("Última consulta completa");
		expect(summary.fix).toBe("read-details");
	});

	test("a explicação diz o que falhou, sem código de erro nem contagem de consultas", () => {
		const { detail } = summarizeSync(
			overview({
				status: "failing",
				targets: ["failing", "ok"],
				lastError: "O DJEN está fora do ar ou com problema (HTTP 503).",
			}),
			now,
		);
		expect(detail).toBe(
			"A consulta da OAB/MG 0 está falhando. O DJEN está fora do ar ou com problema.",
		);
	});

	test("dia que o DJEN não entrega é dito pela data", () => {
		const summary = summarizeSync(
			overview({
				status: "failing",
				targets: ["failing"],
				stuckDays: ["2026-06-10"],
			}),
			now,
		);
		expect(summary.reliable).toBe(false);
		expect(summary.detail).toContain("Falta ler: 10/06/2026.");
	});

	test("a lista de consultas não mostra em dia o que o aviso chama de atrasado", () => {
		const [target] = overview({
			status: "ok",
			lastSuccessAt: "2027-01-03T15:00:00Z",
		}).targets;
		expect(target && targetStatus(target, now)).toBe("late");
		const [fresh] = overview({ status: "ok" }).targets;
		expect(fresh && targetStatus(fresh, now)).toBe("ok");
	});

	test("publicação de homônimo tem aviso próprio e também derruba a confiança", () => {
		const base = overview({ status: "failing", targets: ["ok"], missing: 1 });
		const summary = summarizeSync(
			{
				...base,
				problems: base.problems.map((problem) => ({
					...problem,
					kind: "not_yours" as const,
				})),
			},
			now,
		);
		expect(summary).toMatchObject({ reliable: false, fix: "read-details" });
		expect(summary.title).toContain("de outra pessoa");
	});

	test("resposta sem o DJEN não é tratada como tudo certo", () => {
		expect(
			summarizeSync(
				{ coverage: "oab", sources: [], targets: [], problems: [] },
				now,
			).reliable,
		).toBe(false);
	});
});

test("publicação que sumiu é identificada, e registro estranho não quebra a tela", () => {
	const known = {
		courtCode: "TJMG",
		cnjNumber: null,
		availableOn: "2027-01-04",
		court: null,
	};
	expect(parseMissing(JSON.stringify(known))).toEqual(known);
	expect(parseMissing("{}")).toBeNull();
	expect(parseMissing("<html>")).toBeNull();
});

test("publicação de outra pessoa cortada no meio ainda pode ser conferida", () => {
	const raw = JSON.stringify({
		tribunal: "TJMG",
		processo: null,
		disponibilizacao: "2027-01-04",
		orgao: null,
		advogados: [],
		texto: "Texto.",
	});
	expect(parseLeftOut(raw)).toMatchObject({ texto: "Texto." });
	expect(parseLeftOut(raw.slice(0, 60))).toBeNull();
});
