import type { ModuleDb } from "@rito/db";
import { type Logger, notFound, type RequestContext } from "@rito/module-kit";
import { DocumentVersionRepository } from "../../repositories/document-version-repository.ts";
import { parseContent } from "./content.ts";
import { requireDocument } from "./document-rules.ts";
import { toVersionView } from "./document-views.ts";
import {
	type FieldValues,
	type MissingField,
	resolveFields,
} from "./fields.ts";
import {
	type DocumentLinks,
	type DocumentsDeps,
	loadFieldSources,
} from "./links.ts";
import { hideInOldVersion, revealPersonalData } from "./personal-data.ts";

export interface ReadingDeps {
	db: ModuleDb;
	/** Contratos dos outros módulos. */
	contracts: DocumentsDeps;
}

export interface FieldDeps {
	contracts: DocumentsDeps;
	logger: Logger;
	now: () => Date;
}

/** `false` quando o caso está oculto para o agente: para ele, o documento não existe. */
export async function canSeeCase(
	contracts: DocumentsDeps,
	ctx: RequestContext,
	caseId: string | null,
) {
	if (ctx.actor.kind !== "agent" || caseId === null) return true;
	return (await contracts.cases.getByIds(ctx, [caseId])).length > 0;
}

export async function loadDocument(
	{ db, contracts }: ReadingDeps,
	ctx: RequestContext,
	id: string,
) {
	const found = await db.run(ctx, ({ tx }) => requireDocument(ctx, tx, id));
	if (!(await canSeeCase(contracts, ctx, found.caseId))) {
		throw notFound("Documento");
	}
	return found;
}

/** Sem `number`, a última versão. */
export async function readVersion(
	deps: ReadingDeps,
	ctx: RequestContext,
	id: string,
	number?: number,
) {
	const document = await loadDocument(deps, ctx, id);
	const wanted = number ?? document.latestVersion.number;
	const version = await deps.db.run(ctx, ({ tx }) =>
		new DocumentVersionRepository(tx).find(id, wanted),
	);
	if (!version) throw notFound("Versão");
	return {
		document,
		version: toVersionView(ctx, version, document.hidden),
		content:
			ctx.actor.kind !== "agent"
				? revealPersonalData(version.content, document.hidden)
				: // No que um agente escreveu, trocar mais alguma coisa confirmaria um número que ele chutou.
					version.authorKind === "agent"
					? version.content
					: hideInOldVersion(
							version.content,
							document.hiddenAfter(version.number),
						),
	};
}

export async function fillFields(
	{ contracts, logger, now }: FieldDeps,
	ctx: RequestContext,
	document: DocumentLinks & { createdByUserId: string },
	content: string,
): Promise<{ values: FieldValues; missing: MissingField[] }> {
	const { fields } = parseContent(content);
	return resolveFields(
		fields,
		await loadFieldSources(contracts, ctx, document, fields, {
			now: now(),
			logger,
		}),
	);
}

/** Texto pronto para mostrar ou exportar, com dado pessoal: só para pessoa. */
export async function readFilledVersion(
	deps: ReadingDeps & FieldDeps,
	ctx: RequestContext,
	id: string,
	number: number | undefined,
) {
	const { document, version, content } = await readVersion(
		deps,
		ctx,
		id,
		number,
	);
	const approved = document.approval?.version === version.number;
	const { values, missing } = approved
		? { values: document.frozenValues, missing: [] }
		: await fillFields(deps, ctx, document, content);
	return { document, version, content, approved, values, missing };
}
