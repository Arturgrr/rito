import { describe, expect, test } from "vitest";
import type { SyncOverview } from "./-queries.ts";
import { summarizeSync } from "./-sync.ts";

const now = new Date("2027-01-04T18:00:00Z");
const success = "2027-01-04T17:30:00Z";

type Status = SyncOverview["sources"][number]["status"];

function overview({
	status,
	lastSuccessAt = success,
	targets = [status],
	unread = 0,
}: {
	status: Status;
	lastSuccessAt?: string | null;
	targets?: Status[];
	unread?: number;
}): SyncOverview {
	return {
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
			key: `MG-${index}`,
			status: target,
			coveredThrough: null,
			lastAttemptAt: null,
			lastSuccessAt,
			failingSince: null,
			nextAttemptAt: success,
			lastError: null,
		})),
		problems: Array.from({ length: unread }, (_, index) => ({
			id: `${index}`,
			source: "djen" as const,
			externalKey: `${index}`,
			reason: "Sem data.",
			raw: "{}",
			foundAt: success,
		})),
	};
}

describe("situação do DJEN", () => {
	test("tudo certo: diz a hora e não depende do DataJud", () => {
		expect(summarizeSync(overview({ status: "ok" }), now)).toMatchObject({
			reliable: true,
			title: "DJEN consultado hoje às 14:30, sem falhas",
			message: null,
		});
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

	test("sem OAB nem processo, pede cadastro em vez de consulta", () => {
		expect(
			summarizeSync(
				overview({ status: "never_ran", lastSuccessAt: null, targets: [] }),
				now,
			),
		).toMatchObject({ reliable: false, fix: "register-oab" });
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

	test("falha de consulta vem antes da publicação ilegível", () => {
		expect(
			summarizeSync(
				overview({ status: "failing", targets: ["failing"], unread: 1 }),
				now,
			).title,
		).toContain("Última consulta completa");
	});

	test("resposta sem o DJEN não é tratada como tudo certo", () => {
		expect(
			summarizeSync({ sources: [], targets: [], problems: [] }, now).reliable,
		).toBe(false);
	});
});
