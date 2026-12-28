import {
	type ClientQualification,
	type ClientSummary,
	type ClientsApi,
	clientArchived,
	clientCreated,
} from "@rito/contracts";
import { DatabaseError, type ModuleDb, type Transaction } from "@rito/db";
import {
	AppError,
	assertHuman,
	assertNotAgent,
	hideTaxIds,
	notFound,
	type RequestContext,
} from "@rito/module-kit";
import {
	and,
	asc,
	eq,
	inArray,
	isNotNull,
	isNull,
	ne,
	or,
	type SQL,
	sql,
} from "drizzle-orm";
import { clientContacts, clients } from "../../database/schema/index.ts";
import {
	compactDocument,
	isValidDocument,
	maskDocument,
} from "./brazilian-documents.ts";

type ClientRow = typeof clients.$inferSelect;
type ContactRow = typeof clientContacts.$inferSelect;

export interface ClientInput {
	kind: ClientSummary["kind"];
	name: string;
	document?: string | null;
	identityCard?: string | null;
	nationality?: string | null;
	maritalStatus?: string | null;
	occupation?: string | null;
	email?: string | null;
	phone?: string | null;
	address?: string | null;
	notes?: string | null;
}

export interface ContactInput {
	name: string;
	relationship?: string | null;
	phone?: string | null;
	email?: string | null;
	notes?: string | null;
}

export type ArchiveFilter = "active" | "archived" | "all";

const FIELD_LABELS: Record<keyof ClientInput, string> = {
	kind: "tipo",
	name: "nome",
	document: "CPF/CNPJ",
	identityCard: "RG",
	nationality: "nacionalidade",
	maritalStatus: "estado civil",
	occupation: "profissão",
	email: "e-mail",
	phone: "telefone",
	address: "endereço",
	notes: "observações",
};
const FIELDS = Object.keys(FIELD_LABELS) as (keyof ClientInput)[];

/** O que uma peça costuma pedir na qualificação da parte. */
const QUALIFICATION_FIELDS = {
	person: [
		"document",
		"identityCard",
		"nationality",
		"maritalStatus",
		"occupation",
		"address",
	],
	company: ["document", "address"],
} as const satisfies Record<
	ClientSummary["kind"],
	readonly (keyof ClientInput)[]
>;

export function createClientService(input: { db: ModuleDb }) {
	const { run } = input.db;
	const runWithDocument: ModuleDb["run"] = (ctx, work) =>
		run(ctx, work).catch((error: unknown) => {
			throw duplicateOr(error);
		});

	const api: ClientsApi = {
		async getByIds(ctx, ids) {
			if (ids.length === 0) return [];
			const rows = await run(ctx, ({ tx }) =>
				tx
					.select()
					.from(clients)
					.where(inArray(clients.id, [...ids]))
					.orderBy(asc(clients.searchName), asc(clients.id)),
			);
			return rows.map((row) => toSummary(ctx, row));
		},
		async require(ctx, id) {
			return toSummary(ctx, await run(ctx, ({ tx }) => requireRow(tx, id)));
		},
		async getQualification(ctx, id): Promise<ClientQualification> {
			assertNotAgent(ctx, "client.read_qualification");
			const row = await run(ctx, ({ tx }) => requireRow(tx, id));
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
			};
		},
		/** Inclui arquivados, depois dos ativos: caso antigo ainda precisa ser achado pelo cliente. */
		async search(ctx, query, limit) {
			const rows = await run(ctx, ({ tx }) =>
				tx
					.select()
					.from(clients)
					.where(matches(ctx, query))
					.orderBy(
						isNotNull(clients.archivedAt),
						asc(clients.searchName),
						asc(clients.id),
					)
					.limit(limit),
			);
			return rows.map((row) => toSummary(ctx, row));
		},
	};

	return {
		api,

		async list(
			ctx: RequestContext,
			filter: {
				query?: string;
				archived: ArchiveFilter;
				page: number;
				pageSize: number;
			},
		) {
			assertNotAgent(ctx, "client.list");
			const where = and(
				filter.query ? matches(ctx, filter.query) : undefined,
				archiveCondition(filter.archived),
			);
			return run(ctx, async ({ tx }) => {
				const rows = await tx
					.select()
					.from(clients)
					.where(where)
					.orderBy(asc(clients.searchName), asc(clients.id))
					.limit(filter.pageSize)
					.offset((filter.page - 1) * filter.pageSize);
				return {
					items: rows.map((row) => ({
						...toSummary(ctx, row),
						email: row.email,
						phone: row.phone,
					})),
					total: await tx.$count(clients, where),
					page: filter.page,
					pageSize: filter.pageSize,
				};
			});
		},

		/** Traz o documento completo: só para a tela de detalhe. */
		async get(ctx: RequestContext, id: string) {
			assertNotAgent(ctx, "client.read");
			return run(ctx, ({ tx }) => loadDetail(tx, id));
		},

		async create(ctx: RequestContext, data: ClientInput) {
			assertHuman(ctx, "client.create");
			const document = parseDocument(data.kind, data.document);
			return runWithDocument(ctx, async ({ tx, publish, audit }) => {
				await assertDocumentIsFree(tx, document);
				const [row] = await tx
					.insert(clients)
					.values({
						...data,
						document,
						searchName: searchable(data.name),
						tenantId: ctx.tenantId,
					})
					.returning();
				if (!row) throw new Error("client insert returned nothing");
				await publish(clientCreated, { clientId: row.id });
				await audit({
					action: "client.created",
					entityType: "client",
					entityId: row.id,
					summary: `Cliente ${auditName(row.name)} cadastrado.`,
				});
				return toDetail(row, []);
			});
		},

		async update(ctx: RequestContext, id: string, patch: Partial<ClientInput>) {
			assertHuman(ctx, "client.update");
			return runWithDocument(ctx, async ({ tx, audit }) => {
				const current = await requireRow(tx, id, { lock: true });
				const kind = patch.kind ?? current.kind;
				const next = {
					...patch,
					// Trocar só o tipo também invalida o documento que já estava gravado.
					document: parseDocument(
						kind,
						patch.document === undefined ? current.document : patch.document,
					),
				};
				const changed = FIELDS.filter(
					(field) =>
						next[field] !== undefined && next[field] !== current[field],
				);
				if (changed.length > 0) {
					if (changed.includes("document")) {
						await assertDocumentIsFree(tx, next.document, id);
					}
					await tx
						.update(clients)
						.set({
							...next,
							searchName: searchable(patch.name ?? current.name),
						})
						.where(eq(clients.id, id));
					await audit({
						action: "client.updated",
						entityType: "client",
						entityId: id,
						summary: `Cadastro do cliente ${auditName(patch.name ?? current.name)} alterado: ${changed
							.map((field) => FIELD_LABELS[field])
							.join(", ")}.`,
					});
				}
				return loadDetail(tx, id);
			});
		},

		async archive(ctx: RequestContext, id: string) {
			assertHuman(ctx, "client.archive");
			return run(ctx, async ({ tx, publish, audit }) => {
				const [row] = await tx
					.update(clients)
					.set({ archivedAt: new Date() })
					.where(and(eq(clients.id, id), isNull(clients.archivedAt)))
					.returning({ name: clients.name });
				if (!row) {
					await requireRow(tx, id);
					throw new AppError("conflict", "Este cliente já está arquivado.");
				}
				await publish(clientArchived, { clientId: id });
				await audit({
					action: "client.archived",
					entityType: "client",
					entityId: id,
					summary: `Cliente ${auditName(row.name)} arquivado.`,
				});
				return loadDetail(tx, id);
			});
		},

		async unarchive(ctx: RequestContext, id: string) {
			assertHuman(ctx, "client.unarchive");
			return run(ctx, async ({ tx, audit }) => {
				const [row] = await tx
					.update(clients)
					.set({ archivedAt: null })
					.where(and(eq(clients.id, id), isNotNull(clients.archivedAt)))
					.returning({ name: clients.name });
				if (!row) {
					await requireRow(tx, id);
					throw new AppError("conflict", "Este cliente não está arquivado.");
				}
				await audit({
					action: "client.unarchived",
					entityType: "client",
					entityId: id,
					summary: `Cliente ${auditName(row.name)} voltou para a lista de ativos.`,
				});
				return loadDetail(tx, id);
			});
		},

		async addContact(
			ctx: RequestContext,
			clientId: string,
			data: ContactInput,
		) {
			assertHuman(ctx, "client_contact.create");
			return run(ctx, async ({ tx, audit }) => {
				const client = await requireRow(tx, clientId);
				const [row] = await tx
					.insert(clientContacts)
					.values({ ...data, clientId, tenantId: ctx.tenantId })
					.returning();
				if (!row) throw new Error("contact insert returned nothing");
				await audit({
					action: "client_contact.created",
					entityType: "client",
					entityId: clientId,
					summary: `Contato adicionado ao cliente ${auditName(client.name)}.`,
				});
				return toContact(row);
			});
		},

		async updateContact(
			ctx: RequestContext,
			clientId: string,
			contactId: string,
			data: ContactInput,
		) {
			assertHuman(ctx, "client_contact.update");
			return run(ctx, async ({ tx, audit }) => {
				const [row] = await tx
					.update(clientContacts)
					.set({
						name: data.name,
						relationship: data.relationship ?? null,
						phone: data.phone ?? null,
						email: data.email ?? null,
						notes: data.notes ?? null,
					})
					.where(contactOf(clientId, contactId))
					.returning();
				if (!row) throw notFound("Contato");
				const client = await requireRow(tx, clientId);
				await audit({
					action: "client_contact.updated",
					entityType: "client",
					entityId: clientId,
					summary: `Contato do cliente ${auditName(client.name)} alterado.`,
				});
				return toContact(row);
			});
		},

		async removeContact(
			ctx: RequestContext,
			clientId: string,
			contactId: string,
		) {
			assertHuman(ctx, "client_contact.delete");
			await run(ctx, async ({ tx, audit }) => {
				const [row] = await tx
					.delete(clientContacts)
					.where(contactOf(clientId, contactId))
					.returning({ id: clientContacts.id });
				if (!row) throw notFound("Contato");
				const client = await requireRow(tx, clientId);
				await audit({
					action: "client_contact.deleted",
					entityType: "client",
					entityId: clientId,
					summary: `Contato removido do cliente ${auditName(client.name)}.`,
				});
			});
		},

		/** Visão para agente: diz o que falta na qualificação sem mostrar nenhum valor. */
		async describeForAgent(ctx: RequestContext, id: string) {
			const row = await run(ctx, ({ tx }) => requireRow(tx, id));
			return {
				...toSummary(ctx, row),
				missingForPleadings: QUALIFICATION_FIELDS[row.kind]
					.filter((field) => !row[field])
					.map((field) => FIELD_LABELS[field]),
			};
		},
	};
}

export type ClientService = ReturnType<typeof createClientService>;

async function requireRow(
	tx: Transaction,
	id: string,
	options: { lock?: boolean } = {},
): Promise<ClientRow> {
	const query = tx.select().from(clients).where(eq(clients.id, id));
	const [row] = await (options.lock ? query.for("no key update") : query);
	if (!row) throw notFound("Cliente");
	return row;
}

async function loadDetail(tx: Transaction, id: string) {
	const row = await requireRow(tx, id);
	const contacts = await tx
		.select()
		.from(clientContacts)
		.where(eq(clientContacts.clientId, id))
		.orderBy(asc(clientContacts.id));
	return toDetail(row, contacts);
}

async function assertDocumentIsFree(
	tx: Transaction,
	document: string | null,
	exceptId?: string,
) {
	if (!document) return;
	const [existing] = await tx
		.select({ id: clients.id })
		.from(clients)
		.where(
			and(
				eq(clients.document, document),
				exceptId ? ne(clients.id, exceptId) : undefined,
			),
		);
	if (existing) throw duplicateDocument(existing);
}

function duplicateDocument(existing?: { id: string }): AppError {
	return new AppError(
		"conflict",
		"Já existe um cliente com este CPF ou CNPJ. Procure também nos arquivados.",
		existing && { clientId: existing.id },
	);
}

/** Dois cadastros ao mesmo tempo passam pela conferência; quem perde esbarra na restrição do banco. */
function duplicateOr(error: unknown): unknown {
	return error instanceof DatabaseError &&
		error.constraint === "clients_tenant_document_uq"
		? duplicateDocument()
		: error;
}

function parseDocument(
	kind: ClientSummary["kind"],
	value: string | null | undefined,
): string | null {
	if (!value) return null;
	const document = compactDocument(value);
	if (isValidDocument(kind, document)) return document;
	const message =
		kind === "person"
			? "CPF inválido. Confira os números."
			: "CNPJ inválido. Confira os números e letras.";
	throw new AppError("invalid_input", message, {
		fields: [{ path: "/document", message }],
	});
}

const contactOf = (clientId: string, contactId: string) =>
	and(eq(clientContacts.id, contactId), eq(clientContacts.clientId, clientId));

function archiveCondition(filter: ArchiveFilter): SQL | undefined {
	if (filter === "active") return isNull(clients.archivedAt);
	if (filter === "archived") return isNotNull(clients.archivedAt);
	return undefined;
}

/**
 * Cada palavra precisa aparecer no nome, em qualquer ordem, ou o texto é parte do documento. Agente só
 * acha pelo documento inteiro: com pedaços daria para descobrir o CPF um número por vez.
 */
function matches(ctx: RequestContext, query: string): SQL | undefined {
	const words = normalize(query).split(" ").filter(Boolean).slice(0, 10);
	if (words.length === 0) return sql`false`;
	const byName = and(
		...words.map((word) => sql`position(${word} in ${clients.searchName}) > 0`),
	);
	const document = compactDocument(query);
	if (ctx.actor.kind === "agent") {
		return or(byName, eq(clients.document, document));
	}
	if (document.length < 3 || !/\d/.test(document)) return byName;
	return or(byName, sql`position(${document} in ${clients.document}) > 0`);
}

/** Nome para a trilha: sem CPF/CNPJ e curto, porque o resumo da trilha tem limite de tamanho. */
function auditName(name: string): string {
	const letters = [...hideTaxIds(name)];
	return letters.length > 120
		? `${letters.slice(0, 120).join("")}…`
		: letters.join("");
}

const normalize = (text: string) =>
	text
		.normalize("NFD")
		.replace(/\p{M}/gu, "")
		.toLowerCase()
		.replace(/\s+/g, " ")
		.trim();

/** O nome empresarial do MEI costuma trazer o CPF do dono, e a busca não pode revelar isso a um agente. */
const searchable = (name: string) => normalize(hideTaxIds(name));

function toSummary(ctx: RequestContext, row: ClientRow): ClientSummary {
	return {
		id: row.id,
		kind: row.kind,
		name: ctx.actor.kind === "agent" ? hideTaxIds(row.name) : row.name,
		maskedDocument: row.document && maskDocument(row.document),
		archived: row.archivedAt !== null,
	};
}

function toDetail(row: ClientRow, contacts: ContactRow[]) {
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
		contacts: contacts.map(toContact),
	};
}

function toContact(row: ContactRow) {
	return {
		id: row.id,
		name: row.name,
		relationship: row.relationship,
		phone: row.phone,
		email: row.email,
		notes: row.notes,
	};
}
