import {
	agentDraftCreated,
	type DocumentSummary,
	type DocumentsApi,
	type documentStatus,
} from "@rito/contracts";
import type { ModuleDb, Transaction } from "@rito/db";
import {
	AppError,
	assertHuman,
	type CivilDate,
	notFound,
	type RequestContext,
	today,
} from "@rito/module-kit";
import {
	and,
	desc,
	eq,
	exists,
	ilike,
	inArray,
	isNotNull,
	isNull,
	not,
	or,
	type SQL,
	sql,
} from "drizzle-orm";
import type { z } from "zod";
import {
	type DocumentKind,
	documentApprovals,
	documentFilings,
	documents,
	documentVersions,
} from "../persistence/schema.ts";
import { normalizeContent, parseContent } from "./content.ts";
import {
	type FieldValues,
	type MissingField,
	resolveFields,
} from "./fields.ts";
import {
	assertLinks,
	type DocumentLinks,
	type DocumentsDeps,
	loadFieldSources,
} from "./links.ts";
import { restorePersonalData } from "./personal-data.ts";
import { withPrivateErrors } from "./private-errors.ts";
import { renderDocx } from "./render-docx.ts";
import { renderHtml } from "./render-html.ts";
import type { TemplateService } from "./template-service.ts";

type Status = z.output<typeof documentStatus>;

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
	status: Status;
	createdByKind: "user" | "agent";
	revision: number;
	latestVersion: VersionView;
	approval: { version: number; approvedAt: string; userId: string } | null;
	filing: { filedOn: CivilDate; protocolNumber: string; userId: string } | null;
	createdAt: string;
	updatedAt: string;
}

export interface DocumentFilter {
	query?: string;
	status?: Status;
	caseId?: string;
	clientId?: string;
	page: number;
	pageSize: number;
}

export interface CreateDocumentInput extends Partial<DocumentLinks> {
	title: string;
	kind: DocumentKind;
	content?: string;
	templateId?: string;
}

export type DocumentService = ReturnType<typeof createDocumentService>;

export function createDocumentService(input: {
	db: ModuleDb;
	deps: DocumentsDeps;
	templates: Pick<TemplateService, "get">;
	now?: () => Date;
}) {
	const { deps, templates } = input;
	const now = input.now ?? (() => new Date());
	const run = withPrivateErrors(input.db);

	/** `false` quando o caso está oculto para o agente: para ele, o documento não existe. */
	async function canSeeCase(ctx: RequestContext, caseId: string | null) {
		if (ctx.actor.kind !== "agent" || caseId === null) return true;
		return (await deps.cases.getByIds(ctx, [caseId])).length > 0;
	}

	async function load(ctx: RequestContext, id: string) {
		const found = await run(ctx, ({ tx }) => requireDocument(tx, id));
		if (!(await canSeeCase(ctx, found.caseId))) throw notFound("Documento");
		return found;
	}

	async function visibleTo(ctx: RequestContext): Promise<SQL | undefined> {
		if (ctx.actor.kind !== "agent") return undefined;
		const linked = await run(ctx, ({ tx }) =>
			tx
				.selectDistinct({ caseId: documents.caseId })
				.from(documents)
				.where(isNotNull(documents.caseId)),
		);
		const caseIds = linked.flatMap(({ caseId }) => (caseId ? [caseId] : []));
		const visible = await deps.cases.getByIds(ctx, caseIds);
		return or(
			isNull(documents.caseId),
			inArray(
				documents.caseId,
				visible.map(({ id }) => id),
			),
		);
	}

	async function readVersion(ctx: RequestContext, id: string, number?: number) {
		const document = await load(ctx, id);
		const wanted = number ?? document.latestVersion.number;
		const [version] = await run(ctx, ({ tx }) =>
			tx
				.select()
				.from(documentVersions)
				.where(
					and(
						eq(documentVersions.documentId, id),
						eq(documentVersions.number, wanted),
					),
				),
		);
		if (!version) throw notFound("Versão");
		return {
			document,
			version: toVersionView(version),
			content: version.content,
		};
	}

	async function resolve(
		ctx: RequestContext,
		document: DocumentView & { createdByUserId: string },
		content: string,
	): Promise<{ values: FieldValues; missing: MissingField[] }> {
		const { fields } = parseContent(content);
		return resolveFields(
			fields,
			await loadFieldSources(deps, ctx, document, fields, now()),
		);
	}

	/** Texto pronto para mostrar ou exportar, com dado pessoal: só para pessoa. */
	async function prepare(
		ctx: RequestContext,
		id: string,
		number: number | undefined,
	) {
		const { document, version, content } = await readVersion(ctx, id, number);
		const approved = document.approval?.version === version.number;
		const { values, missing } = approved
			? { values: document.frozenValues, missing: [] }
			: await resolve(ctx, document, content);
		return { document, version, content, approved, values, missing };
	}

	const api: DocumentsApi = {
		async listByCase(ctx, caseId): Promise<DocumentSummary[]> {
			if (!(await canSeeCase(ctx, caseId))) return [];
			const rows = await run(ctx, ({ tx }) =>
				selectDocuments(tx, eq(documents.caseId, caseId)),
			);
			return rows.map(toView).map((view) => ({
				id: view.id,
				title: view.title,
				status: view.status,
				caseId: view.caseId,
				updatedAt: view.updatedAt,
			}));
		},
	};

	return {
		api,

		async list(ctx: RequestContext, filter: DocumentFilter) {
			const visible = await visibleTo(ctx);
			return run(ctx, async ({ tx }) => {
				const where = and(
					isNull(documents.deletedAt),
					visible,
					filter.query
						? ilike(
								documents.title,
								`%${filter.query.replace(/[\\%_]/g, "\\$&")}%`,
							)
						: undefined,
					filter.caseId ? eq(documents.caseId, filter.caseId) : undefined,
					filter.clientId ? eq(documents.clientId, filter.clientId) : undefined,
					filter.status ? hasStatus(tx, filter.status) : undefined,
				);
				const rows = await selectDocuments(tx, where)
					.limit(filter.pageSize)
					.offset((filter.page - 1) * filter.pageSize);
				return {
					items: rows.map(toView),
					total: await tx.$count(documents, where),
					page: filter.page,
					pageSize: filter.pageSize,
				};
			});
		},

		async get(ctx: RequestContext, id: string, version?: number) {
			const found = await readVersion(ctx, id, version);
			return {
				document: found.document,
				version: found.version,
				content: found.content,
			};
		},

		async listVersions(
			ctx: RequestContext,
			id: string,
		): Promise<VersionView[]> {
			await load(ctx, id);
			const rows = await run(ctx, ({ tx }) =>
				tx
					.select()
					.from(documentVersions)
					.where(eq(documentVersions.documentId, id))
					.orderBy(desc(documentVersions.number)),
			);
			return rows.map(toVersionView);
		},

		async create(ctx: RequestContext, data: CreateDocumentInput) {
			const author = authorOf(ctx);
			if (data.content !== undefined && data.templateId) {
				throw new AppError(
					"invalid_input",
					"Informe o texto ou o modelo, não os dois.",
				);
			}
			const links: DocumentLinks = {
				caseId: data.caseId ?? null,
				clientId: data.clientId ?? null,
				proceedingId: data.proceedingId ?? null,
				oabRegistrationId: data.oabRegistrationId ?? null,
			};
			await assertLinks(deps, ctx, links);
			const template = data.templateId
				? await templates.get(ctx, data.templateId)
				: null;
			const content = normalizeContent(template?.content ?? data.content ?? "");
			return run(ctx, async ({ tx, publish, audit }) => {
				const [row] = await tx
					.insert(documents)
					.values({
						...links,
						tenantId: ctx.tenantId,
						title: data.title,
						kind: data.kind,
						templateId: data.templateId ?? null,
						createdByKind: author.kind,
						createdByUserId: author.userId,
					})
					.returning({ id: documents.id });
				if (!row) throw new Error("document insert failed");
				await tx.insert(documentVersions).values({
					tenantId: ctx.tenantId,
					documentId: row.id,
					number: 1,
					content,
					...versionAuthor(author),
				});
				if (author.kind === "agent") {
					await publish(agentDraftCreated, {
						documentId: row.id,
						title: data.title,
						caseId: links.caseId,
					});
				}
				await audit({
					action: "document.created",
					entityType: "document",
					entityId: row.id,
					summary:
						author.kind === "agent"
							? "Rascunho de documento criado por agente de IA."
							: "Documento criado.",
				});
				return { id: row.id };
			});
		},

		/** Título, tipo e vínculos. Aprovado, não muda mais. */
		async updateDetails(
			ctx: RequestContext,
			id: string,
			data: Partial<DocumentLinks> & {
				revision: number;
				title?: string;
				kind?: DocumentKind;
			},
		) {
			assertHuman(ctx, "document.update");
			const { revision, ...changes } = data;
			const current = await load(ctx, id);
			await assertLinks(deps, ctx, {
				caseId: current.caseId,
				clientId: current.clientId,
				proceedingId: current.proceedingId,
				oabRegistrationId: current.oabRegistrationId,
				...changes,
			});
			await run(ctx, async ({ tx, audit }) => {
				await lockDocument(tx, id);
				assertDraft(await requireDocument(tx, id));
				// `current.revision` também: os vínculos foram conferidos contra aquela leitura.
				const updated = await tx
					.update(documents)
					.set({ ...changes, revision: revision + 1 })
					.where(
						and(
							eq(documents.id, id),
							eq(documents.revision, revision),
							eq(documents.revision, current.revision),
						),
					)
					.returning({ id: documents.id });
				if (updated.length === 0) throw staleDocument();
				await audit({
					action: "document.updated",
					entityType: "document",
					entityId: id,
					summary: "Dados do documento alterados.",
				});
			});
		},

		/**
		 * Todo salvamento cria uma versão. Quem salva diz de qual versão partiu; se já existe outra mais
		 * nova, recusa em vez de esconder o trabalho de alguém.
		 */
		async addVersion(
			ctx: RequestContext,
			id: string,
			data: { baseVersion: number; content: string; note?: string },
		): Promise<VersionView> {
			const author = authorOf(ctx);
			const seen = await load(ctx, id);
			return run(ctx, async ({ tx, audit }) => {
				await lockDocument(tx, id);
				const document = await requireDocument(tx, id);
				assertDraft(document);
				if (document.caseId !== seen.caseId) throw staleDocument();
				const { latestVersion } = document;
				if (latestVersion.number !== data.baseVersion) {
					throw new AppError(
						"conflict",
						`Já existe a versão ${latestVersion.number}, mais nova que a sua. Abra a versão atual antes de salvar.`,
						{
							latestVersion: latestVersion.number,
							authorKind: latestVersion.authorKind,
						},
					);
				}
				const content = normalizeContent(
					author.kind === "agent"
						? restorePersonalData(data.content, document.latestContent)
						: data.content,
				);
				const [row] = await tx
					.insert(documentVersions)
					.values({
						tenantId: ctx.tenantId,
						documentId: id,
						number: latestVersion.number + 1,
						content,
						note: data.note ?? null,
						...versionAuthor(author),
					})
					.returning();
				if (!row) throw new Error("version insert failed");
				await audit({
					action: "document.version_added",
					entityType: "document",
					entityId: id,
					summary: `Versão ${row.number} ${author.kind === "agent" ? "escrita por agente de IA" : "salva"}.`,
				});
				return toVersionView(row);
			});
		},

		/** Congela o texto e o valor de cada campo. Recusa se algum campo ficaria em branco. */
		async approve(ctx: RequestContext, id: string, version: number) {
			assertHuman(ctx, "document.approve");
			const { userId } = ctx.actor;
			const seen = await load(ctx, id);
			const { values, missing } = await resolve(ctx, seen, seen.latestContent);
			await run(ctx, async ({ tx, audit }) => {
				await lockDocument(tx, id);
				const document = await requireDocument(tx, id);
				assertDraft(document);
				if (
					document.latestVersion.number !== version ||
					seen.latestVersion.number !== version ||
					document.revision !== seen.revision
				) {
					throw staleDocument();
				}
				if (missing.length > 0) {
					throw new AppError(
						"unprocessable",
						"Faltam dados para preencher o documento.",
						{ missingFields: missing },
					);
				}
				await tx.insert(documentApprovals).values({
					tenantId: ctx.tenantId,
					documentId: id,
					versionId: document.latestVersionId,
					fieldValues: values,
					approvedByUserId: userId,
				});
				await audit({
					action: "document.approved",
					entityType: "document",
					entityId: id,
					summary: `Versão ${version} aprovada.`,
				});
			});
		},

		/** Volta a rascunho para corrigir antes do protocolo. A aprovação anterior fica no histórico. */
		async reopen(ctx: RequestContext, id: string) {
			assertHuman(ctx, "document.reopen");
			const { userId } = ctx.actor;
			await run(ctx, async ({ tx, audit }) => {
				await lockDocument(tx, id);
				const document = await requireDocument(tx, id);
				if (document.status !== "approved" || !document.approvalId) {
					throw new AppError(
						"conflict",
						"Só um documento aprovado e ainda não protocolado pode ser reaberto.",
					);
				}
				await tx
					.update(documentApprovals)
					.set({ revokedAt: now(), revokedByUserId: userId })
					.where(eq(documentApprovals.id, document.approvalId));
				await audit({
					action: "document.reopened",
					entityType: "document",
					entityId: id,
					summary: "Aprovação desfeita: o documento voltou a rascunho.",
				});
			});
		},

		/** Só anota o protocolo que a pessoa fez no site do tribunal. Repetir corrige data ou número. */
		async recordFiling(
			ctx: RequestContext,
			id: string,
			data: { filedOn: CivilDate; protocolNumber: string },
		) {
			assertHuman(ctx, "document.record_filing");
			const { userId } = ctx.actor;
			if (data.filedOn > today(now())) {
				throw new AppError(
					"invalid_input",
					"A data do protocolo não pode ser no futuro.",
				);
			}
			await run(ctx, async ({ tx, audit }) => {
				await lockDocument(tx, id);
				const document = await requireDocument(tx, id);
				if (!document.approvalId) {
					throw new AppError(
						"conflict",
						"Aprove o documento antes de registrar o protocolo.",
					);
				}
				await tx
					.insert(documentFilings)
					.values({
						...data,
						tenantId: ctx.tenantId,
						documentId: id,
						approvalId: document.approvalId,
						recordedByUserId: userId,
					})
					.onConflictDoUpdate({
						target: [documentFilings.tenantId, documentFilings.documentId],
						set: { ...data, recordedByUserId: userId, updatedAt: now() },
					});
				await audit({
					action: document.filing
						? "document.filing_corrected"
						: "document.filed",
					entityType: "document",
					entityId: id,
					summary: document.filing
						? "Registro do protocolo corrigido."
						: "Protocolo feito fora do Rito foi registrado.",
				});
			});
		},

		async remove(ctx: RequestContext, id: string) {
			assertHuman(ctx, "document.delete");
			await run(ctx, async ({ tx, audit }) => {
				await lockDocument(tx, id);
				assertDraft(await requireDocument(tx, id));
				await tx
					.update(documents)
					.set({ deletedAt: now() })
					.where(eq(documents.id, id));
				await audit({
					action: "document.deleted",
					entityType: "document",
					entityId: id,
					summary: "Rascunho de documento excluído.",
				});
			});
		},

		async preview(ctx: RequestContext, id: string, version?: number) {
			assertHuman(ctx, "document.preview");
			const ready = await prepare(ctx, id, version);
			return {
				version: ready.version.number,
				approved: ready.approved,
				html: renderHtml(ready.content, ready.values),
				missingFields: ready.missing,
			};
		},

		async exportDocx(ctx: RequestContext, id: string, version?: number) {
			assertHuman(ctx, "document.export");
			const ready = await prepare(ctx, id, version);
			return {
				fileName: `${ready.document.title}${ready.approved ? "" : " (rascunho)"}.docx`,
				data: await renderDocx({
					title: ready.document.title,
					content: ready.content,
					values: ready.values,
					draft: !ready.approved,
				}),
			};
		},
	};
}

type Author =
	| { kind: "user"; userId: string }
	| { kind: "agent"; userId: string; clientId: string };

function authorOf(ctx: RequestContext): Author {
	if (ctx.actor.kind === "system") {
		throw new AppError("forbidden", "Rotina automática não escreve documento.");
	}
	return ctx.actor;
}

const versionAuthor = (author: Author) => ({
	authorKind: author.kind,
	authorUserId: author.userId,
	agentClientId: author.kind === "agent" ? author.clientId : null,
});

/** Vale até o fim da transação: aprovar e salvar versão ao mesmo tempo viram uma fila. */
async function lockDocument(tx: Transaction, id: string) {
	await tx.execute(
		sql`select pg_advisory_xact_lock(hashtextextended(${`documents.document:${id}`}, 0))`,
	);
}

function assertDraft(document: Pick<DocumentView, "status">) {
	if (document.status === "draft") return;
	throw new AppError(
		"conflict",
		document.status === "filed"
			? "Este documento já foi protocolado e não pode mudar."
			: "Este documento está aprovado. Reabra antes de alterar.",
	);
}

const staleDocument = () =>
	new AppError(
		"conflict",
		"O documento mudou depois que você abriu. Atualize a tela e confira.",
	);

const isActiveApproval = and(
	eq(documentApprovals.documentId, documents.id),
	isNull(documentApprovals.revokedAt),
);

function hasStatus(tx: Transaction, status: Status): SQL | undefined {
	const approved = exists(
		tx
			.select({ id: documentApprovals.id })
			.from(documentApprovals)
			.where(isActiveApproval),
	);
	const filed = exists(
		tx
			.select({ id: documentFilings.id })
			.from(documentFilings)
			.where(eq(documentFilings.documentId, documents.id)),
	);
	if (status === "filed") return filed;
	return status === "approved" ? and(approved, not(filed)) : not(approved);
}

function selectDocuments(tx: Transaction, where: SQL | undefined) {
	const changedAt =
		sql`greatest(${documents.updatedAt}, ${documentVersions.createdAt}, ${documentApprovals.updatedAt}, ${documentFilings.updatedAt})`.mapWith(
			documents.updatedAt,
		);
	return tx
		.select({
			document: documents,
			version: documentVersions,
			approval: documentApprovals,
			filing: documentFilings,
			changedAt,
		})
		.from(documents)
		.innerJoin(
			documentVersions,
			and(
				eq(documentVersions.documentId, documents.id),
				eq(
					documentVersions.number,
					sql`(select max(v.number) from ${documentVersions} v where v.document_id = ${documents.id})`,
				),
			),
		)
		.leftJoin(documentApprovals, isActiveApproval)
		.leftJoin(documentFilings, eq(documentFilings.documentId, documents.id))
		.where(and(isNull(documents.deletedAt), where))
		.orderBy(desc(changedAt), desc(documents.id));
}

async function requireDocument(tx: Transaction, id: string) {
	const [row] = await selectDocuments(tx, eq(documents.id, id));
	if (!row) throw notFound("Documento");
	return {
		...toView(row),
		createdByUserId: row.document.createdByUserId,
		latestVersionId: row.version.id,
		latestContent: row.version.content,
		approvalId: row.approval?.id ?? null,
		frozenValues: row.approval?.fieldValues ?? {},
	};
}

type DocumentRow = Awaited<ReturnType<typeof selectDocuments>>[number];

function toView(row: DocumentRow): DocumentView {
	const { document, version, approval, filing } = row;
	return {
		id: document.id,
		title: document.title,
		kind: document.kind,
		status: filing ? "filed" : approval ? "approved" : "draft",
		caseId: document.caseId,
		clientId: document.clientId,
		proceedingId: document.proceedingId,
		oabRegistrationId: document.oabRegistrationId,
		createdByKind: document.createdByKind,
		revision: document.revision,
		latestVersion: toVersionView(version),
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

function toVersionView(row: typeof documentVersions.$inferSelect): VersionView {
	return {
		number: row.number,
		authorKind: row.authorKind,
		authorUserId: row.authorUserId,
		agentClientId: row.agentClientId,
		note: row.note,
		createdAt: row.createdAt.toISOString(),
	};
}
