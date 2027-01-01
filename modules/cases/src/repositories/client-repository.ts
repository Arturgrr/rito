import type { Transaction } from "@rito/db";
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
import { clientContacts, clients } from "../database/schema/index.ts";

export type ClientRecord = typeof clients.$inferSelect;
export type NewClient = typeof clients.$inferInsert;
export type ClientContactRecord = typeof clientContacts.$inferSelect;
export type NewClientContact = typeof clientContacts.$inferInsert;

export interface ClientSearch {
	/** Cada palavra precisa aparecer no nome, em qualquer ordem. Vazio não acha ninguém. */
	words: readonly string[];
	/** CPF ou CNPJ sem pontuação, inteiro ou em pedaço. */
	document?: { value: string; match: "whole" | "part" } | undefined;
}

export interface ClientFilter {
	search?: ClientSearch | undefined;
	archived: "active" | "archived" | "all";
}

export class ClientRepository {
	readonly #tx: Transaction;

	constructor(tx: Transaction) {
		this.#tx = tx;
	}

	async findById(
		id: string,
		options: { lock?: boolean } = {},
	): Promise<ClientRecord | undefined> {
		const query = this.#tx.select().from(clients).where(eq(clients.id, id));
		const [row] = await (options.lock ? query.for("no key update") : query);
		return row;
	}

	async findByIds(ids: readonly string[]): Promise<ClientRecord[]> {
		return this.#tx
			.select()
			.from(clients)
			.where(inArray(clients.id, [...ids]))
			.orderBy(asc(clients.searchName), asc(clients.id));
	}

	async findIdByDocument(
		document: string,
		exceptId?: string,
	): Promise<string | undefined> {
		const [row] = await this.#tx
			.select({ id: clients.id })
			.from(clients)
			.where(
				and(
					eq(clients.document, document),
					exceptId ? ne(clients.id, exceptId) : undefined,
				),
			);
		return row?.id;
	}

	/** Inclui arquivados, depois dos ativos. */
	async search(search: ClientSearch, limit: number): Promise<ClientRecord[]> {
		return this.#tx
			.select()
			.from(clients)
			.where(matches(search))
			.orderBy(
				isNotNull(clients.archivedAt),
				asc(clients.searchName),
				asc(clients.id),
			)
			.limit(limit);
	}

	async list(
		filter: ClientFilter,
		page: { page: number; pageSize: number },
	): Promise<{ rows: ClientRecord[]; total: number }> {
		const where = and(
			filter.search && matches(filter.search),
			archiveCondition(filter.archived),
		);
		const rows = await this.#tx
			.select()
			.from(clients)
			.where(where)
			.orderBy(asc(clients.searchName), asc(clients.id))
			.limit(page.pageSize)
			.offset((page.page - 1) * page.pageSize);
		return { rows, total: await this.#tx.$count(clients, where) };
	}

	async create(client: NewClient): Promise<ClientRecord> {
		const [row] = await this.#tx.insert(clients).values(client).returning();
		if (!row) throw new Error("client insert returned nothing");
		return row;
	}

	async update(id: string, patch: Partial<NewClient>): Promise<void> {
		await this.#tx.update(clients).set(patch).where(eq(clients.id, id));
	}

	/** Devolve `undefined` se o cliente não existe ou já está arquivado. */
	async archive(id: string, at: Date): Promise<ClientRecord | undefined> {
		const [row] = await this.#tx
			.update(clients)
			.set({ archivedAt: at })
			.where(and(eq(clients.id, id), isNull(clients.archivedAt)))
			.returning();
		return row;
	}

	/** Devolve `undefined` se o cliente não existe ou não está arquivado. */
	async unarchive(id: string): Promise<ClientRecord | undefined> {
		const [row] = await this.#tx
			.update(clients)
			.set({ archivedAt: null })
			.where(and(eq(clients.id, id), isNotNull(clients.archivedAt)))
			.returning();
		return row;
	}

	async listContacts(clientId: string): Promise<ClientContactRecord[]> {
		return this.#tx
			.select()
			.from(clientContacts)
			.where(eq(clientContacts.clientId, clientId))
			.orderBy(asc(clientContacts.id));
	}

	async addContact(contact: NewClientContact): Promise<ClientContactRecord> {
		const [row] = await this.#tx
			.insert(clientContacts)
			.values(contact)
			.returning();
		if (!row) throw new Error("contact insert returned nothing");
		return row;
	}

	async updateContact(
		clientId: string,
		contactId: string,
		patch: Partial<NewClientContact>,
	): Promise<ClientContactRecord | undefined> {
		const [row] = await this.#tx
			.update(clientContacts)
			.set(patch)
			.where(contactOf(clientId, contactId))
			.returning();
		return row;
	}

	/** Diz se havia o que apagar. */
	async removeContact(clientId: string, contactId: string): Promise<boolean> {
		const removed = await this.#tx
			.delete(clientContacts)
			.where(contactOf(clientId, contactId))
			.returning({ id: clientContacts.id });
		return removed.length > 0;
	}
}

const contactOf = (clientId: string, contactId: string) =>
	and(eq(clientContacts.id, contactId), eq(clientContacts.clientId, clientId));

function archiveCondition(filter: ClientFilter["archived"]): SQL | undefined {
	if (filter === "active") return isNull(clients.archivedAt);
	if (filter === "archived") return isNotNull(clients.archivedAt);
	return undefined;
}

function matches({ words, document }: ClientSearch): SQL | undefined {
	if (words.length === 0) return sql`false`;
	const byName = and(
		...words.map((word) => sql`position(${word} in ${clients.searchName}) > 0`),
	);
	if (!document) return byName;
	return or(
		byName,
		document.match === "whole"
			? eq(clients.document, document.value)
			: sql`position(${document.value} in ${clients.document}) > 0`,
	);
}
