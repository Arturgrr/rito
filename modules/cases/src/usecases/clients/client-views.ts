import type { ClientSummary } from "@rito/contracts";
import { hideTaxIds, type RequestContext } from "@rito/module-kit";
import type {
	ClientContactRecord,
	ClientRecord,
} from "../../repositories/client-repository.ts";
import { maskTaxId } from "./tax-id.ts";

export function toClientSummary(
	ctx: RequestContext,
	row: ClientRecord,
): ClientSummary {
	return {
		id: row.id,
		kind: row.kind,
		name: ctx.actor.kind === "agent" ? hideTaxIds(row.name) : row.name,
		maskedDocument: row.document && maskTaxId(row.document),
		archived: row.archivedAt !== null,
	};
}

export function toClientDetail(
	row: ClientRecord,
	contacts: readonly ClientContactRecord[],
) {
	return {
		id: row.id,
		kind: row.kind,
		name: row.name,
		document: row.document,
		identityCard: row.identityCard,
		nationality: row.nationality,
		maritalStatus: row.maritalStatus,
		occupation: row.occupation,
		email: row.email,
		phone: row.phone,
		address: row.address,
		notes: row.notes,
		archivedAt: row.archivedAt?.toISOString() ?? null,
		createdAt: row.createdAt.toISOString(),
		updatedAt: row.updatedAt.toISOString(),
		contacts: contacts.map(toClientContact),
	};
}

export function toClientContact(row: ClientContactRecord) {
	return {
		id: row.id,
		name: row.name,
		relationship: row.relationship,
		phone: row.phone,
		email: row.email,
		notes: row.notes,
	};
}
