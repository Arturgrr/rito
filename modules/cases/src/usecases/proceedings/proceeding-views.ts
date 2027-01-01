import type { ProceedingSummary } from "@rito/contracts";
import type { ProceedingRecord } from "../../repositories/proceeding-repository.ts";

export function toProceedingSummary(row: ProceedingRecord): ProceedingSummary {
	return {
		id: row.id,
		caseId: row.caseId,
		cnjNumber: row.cnjNumber,
		courtCode: row.courtCode,
		sealed: row.sealed,
		monitored: row.monitored,
	};
}

export function toProceedingDetail(row: ProceedingRecord) {
	return {
		...toProceedingSummary(row),
		instance: row.instance,
		proceedingClass: row.proceedingClass,
		courtUnit: row.courtUnit,
		createdAt: row.createdAt.toISOString(),
	};
}
