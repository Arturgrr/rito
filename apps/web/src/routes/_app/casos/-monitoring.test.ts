import { expect, test } from "vitest";
import type { SyncOverview } from "../publicacoes/-queries.ts";
import { describeMonitoring } from "./-monitoring.ts";

type Status = SyncOverview["sources"][number]["status"];

const overview = (djen: Status, datajud: Status): SyncOverview => ({
	coverage: "oab",
	sources: [
		{ source: "djen", status: djen, lastSuccessAt: null, detail: null },
		{
			source: "datajud",
			status: datajud,
			lastSuccessAt: null,
			detail: "DataJud desligado.",
		},
	],
	targets: [],
	problems: [],
});

test("só promete o que está sendo consultado", () => {
	expect(describeMonitoring(overview("ok", "ok"))).toMatchObject({
		healthy: true,
	});
	expect(describeMonitoring(overview("ok", "never_ran"))).toMatchObject({
		healthy: false,
		movements: "Andamentos: sem consulta ao DataJud agora. DataJud desligado.",
	});
	const broken = describeMonitoring(overview("failing", "late"));
	expect(broken.healthy).toBe(false);
	expect(broken.notices).toContain("com problema agora");
	expect(broken.movements).toContain("com problema agora");
});
