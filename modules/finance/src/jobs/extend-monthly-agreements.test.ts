import { systemContext } from "@rito/module-kit";
import { recordingJobQueue, silentLogger } from "@rito/module-kit/testing";
import { expect, test } from "vitest";
import { financeModule } from "../index.ts";
import { cases, clients, setupFinance } from "../testing/finance-office.ts";

const office = setupFinance();

test("o módulo monta com contrato, rotas, rotina diária e ferramentas", async () => {
	const instance = financeModule.create({
		db: office.database.forModule("finance"),
		env: {},
		logger: silentLogger,
		jobs: recordingJobQueue(),
		deps: { clients, cases },
	});
	await instance.jobs[0]?.run(systemContext(office.ctx.tenantId, "rotina"));
	expect(instance.jobs.map(({ name, cron }) => [name, cron])).toEqual([
		["extend-monthly-agreements", "20 3 * * *"],
	]);
	expect(
		await instance.api.listReceivables(office.ctx, { until: "2099-01-01" }),
	).toEqual([]);
});
