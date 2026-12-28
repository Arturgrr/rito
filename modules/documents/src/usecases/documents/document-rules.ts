import type { Transaction } from "@rito/db";
import { AppError, notFound, type RequestContext } from "@rito/module-kit";
import { DocumentRepository } from "../../repositories/document-repository.ts";
import { DocumentVersionRepository } from "../../repositories/document-version-repository.ts";
import { type DocumentView, toDocumentView } from "./document-views.ts";
import type { DocumentLinks } from "./links.ts";
import type { HiddenValues } from "./personal-data.ts";

/** Não confere se o agente pode ver o caso: fora de uma alteração, use `loadDocument`. */
export async function requireDocument(
	ctx: RequestContext,
	tx: Transaction,
	id: string,
) {
	const row = await new DocumentRepository(tx).findById(id);
	if (!row) throw notFound("Documento");
	const versions = await new DocumentVersionRepository(tx).listHidden(id);
	const hidden = hiddenValuesOf(versions);
	const view = toDocumentView(ctx, row, hidden);
	return {
		...view,
		/** A parte que pode sair do módulo. */
		view,
		createdByUserId: row.document.createdByUserId,
		latestVersionId: row.version.id,
		latestContent: row.version.content,
		approvalId: row.approval?.id ?? null,
		frozenValues: row.approval?.fieldValues ?? {},
		agentTitle: row.document.agentTitle,
		/** Todos os valores ocultos do documento. Nunca sai dos usecases. */
		hidden,
		agentWrote: versions.some(({ authorKind }) => authorKind === "agent"),
		/** Valores que só foram reconhecidos depois da versão `number`. */
		hiddenAfter(number: number): Set<string> {
			const valuesIn = (some: typeof versions) =>
				new Set(hiddenValuesOf(some).values());
			return valuesIn(
				versions.filter((item) => item.number > number),
			).difference(valuesIn(versions.filter((item) => item.number <= number)));
		},
	};
}

export const hiddenValuesOf = (
	versions: readonly { hidden: Record<string, string> }[],
): HiddenValues =>
	new Map(versions.flatMap(({ hidden }) => Object.entries(hidden)));

export function assertDraft(document: Pick<DocumentView, "status">) {
	if (document.status === "draft") return;
	throw new AppError(
		"conflict",
		document.status === "filed"
			? "Este documento já foi protocolado e não pode mudar."
			: "Este documento está aprovado. Reabra antes de alterar.",
	);
}

export const staleDocument = () =>
	new AppError(
		"conflict",
		"O documento mudou depois que você abriu. Atualize a tela e confira.",
	);

export const linksOf = (data: Partial<DocumentLinks>): DocumentLinks => ({
	caseId: data.caseId ?? null,
	clientId: data.clientId ?? null,
	proceedingId: data.proceedingId ?? null,
	oabRegistrationId: data.oabRegistrationId ?? null,
});

type Author =
	| { kind: "user"; userId: string }
	| { kind: "agent"; userId: string; clientId: string };

export function authorOf(ctx: RequestContext): Author {
	if (ctx.actor.kind === "system") {
		throw new AppError("forbidden", "Rotina automática não escreve documento.");
	}
	return ctx.actor;
}

export const versionAuthor = (author: Author) => ({
	authorKind: author.kind,
	authorUserId: author.userId,
	agentClientId: author.kind === "agent" ? author.clientId : null,
});
