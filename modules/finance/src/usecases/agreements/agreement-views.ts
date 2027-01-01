import type { AgreementRecord } from "../../repositories/agreement-repository.ts";

export function toAgreementView(
	row: AgreementRecord & {
		clientName: string | null;
		caseTitle: string | null;
	},
) {
	return {
		id: row.id,
		clientId: row.clientId,
		clientName: row.clientName,
		caseId: row.caseId,
		caseTitle: row.caseTitle,
		kind: row.kind,
		status: row.status,
		description: row.description,
		notes: row.notes,
		amountCents: row.amountCents,
		successFeeBps: row.successFeeBps,
		firstDueOn: row.firstDueOn,
		endsOn: row.endsOn,
	};
}
