import type { documentStatus } from "@rito/contracts";
import type { CivilDate, RequestContext } from "@rito/module-kit";
import type { z } from "zod";
import type {
	DocumentKind,
	DocumentRecord,
} from "../../repositories/document-repository.ts";
import type { DocumentVersionRecord } from "../../repositories/document-version-repository.ts";
import type { DocumentLinks } from "./links.ts";
import { type HiddenValues, maskInline } from "./personal-data.ts";

export interface VersionView {
	number: number;
	/** `agent`: texto escrito por agente de IA. */
	authorKind: "user" | "agent";
	authorUserId: string;
	agentClientId: string | null;
	note: string | null;
	createdAt: string;
}

export interface DocumentView extends DocumentLinks {
	id: string;
	title: string;
	kind: DocumentKind;
	status: z.output<typeof documentStatus>;
	createdByKind: "user" | "agent";
	revision: number;
	latestVersion: VersionView;
	approval: { version: number; approvedAt: string; userId: string } | null;
	filing: { filedOn: CivilDate; protocolNumber: string; userId: string } | null;
	createdAt: string;
	updatedAt: string;
}

export function toDocumentView(
	ctx: RequestContext,
	row: DocumentRecord,
	hidden?: HiddenValues,
): DocumentView {
	const { document, version, approval, filing } = row;
	return {
		id: document.id,
		title: ctx.actor.kind === "agent" ? document.agentTitle : document.title,
		kind: document.kind,
		status: filing ? "filed" : approval ? "approved" : "draft",
		caseId: document.caseId,
		clientId: document.clientId,
		proceedingId: document.proceedingId,
		oabRegistrationId: document.oabRegistrationId,
		createdByKind: document.createdByKind,
		revision: document.revision,
		latestVersion: toVersionView(ctx, version, hidden),
		// Aprovado não recebe versão nova, então a aprovada é sempre a última.
		approval: approval && {
			version: version.number,
			approvedAt: approval.createdAt.toISOString(),
			userId: approval.approvedByUserId,
		},
		filing: filing && {
			filedOn: filing.filedOn,
			protocolNumber: filing.protocolNumber,
			userId: filing.recordedByUserId,
		},
		createdAt: document.createdAt.toISOString(),
		updatedAt: row.changedAt.toISOString(),
	};
}

export function toVersionView(
	ctx: RequestContext,
	row: DocumentVersionRecord,
	hidden?: HiddenValues,
): VersionView {
	return {
		number: row.number,
		authorKind: row.authorKind,
		authorUserId: row.authorUserId,
		agentClientId: row.agentClientId,
		note: ctx.actor.kind === "agent" ? agentNote(row, hidden) : row.note,
		createdAt: row.createdAt.toISOString(),
	};
}

function agentNote(
	{ note, authorKind }: DocumentVersionRecord,
	hidden: HiddenValues | undefined,
): string | null {
	if (note === null) return null;
	if (authorKind === "agent") return maskInline(note);
	// Sem os valores do documento, não dá para saber o que esconder.
	return hidden ? maskInline(note, hidden) : null;
}
