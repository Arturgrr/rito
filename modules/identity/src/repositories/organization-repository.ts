import type { Transaction } from "@rito/db";
import { asc, eq } from "drizzle-orm";
import { member, organization, user } from "../database/schema/index.ts";

/** Escritórios e as pessoas deles. São tabelas globais: aqui o RLS não separa escritório. */
export class OrganizationRepository {
	readonly #tx: Transaction;

	constructor(tx: Transaction) {
		this.#tx = tx;
	}

	async listAll(): Promise<{ id: string; name: string }[]> {
		return this.#tx
			.select({ id: organization.id, name: organization.name })
			.from(organization)
			.orderBy(asc(organization.createdAt));
	}

	async findById(
		id: string,
	): Promise<{ id: string; name: string } | undefined> {
		const [row] = await this.#tx
			.select({ id: organization.id, name: organization.name })
			.from(organization)
			.where(eq(organization.id, id));
		return row;
	}

	/** Devolve o id. */
	async create(data: typeof organization.$inferInsert): Promise<string> {
		const [row] = await this.#tx
			.insert(organization)
			.values(data)
			.returning({ id: organization.id });
		if (!row) throw new Error("organization insert returned nothing");
		return row.id;
	}

	async addMember(data: typeof member.$inferInsert): Promise<void> {
		await this.#tx.insert(member).values(data);
	}

	async listMembers(
		organizationId: string,
	): Promise<{ userId: string; name: string; email: string; role: string }[]> {
		return this.#tx
			.select({
				userId: user.id,
				name: user.name,
				email: user.email,
				role: member.role,
			})
			.from(member)
			.innerJoin(user, eq(user.id, member.userId))
			.where(eq(member.organizationId, organizationId))
			.orderBy(asc(user.name));
	}

	/** Do vínculo mais antigo ao mais novo. */
	async listMembershipsOf(
		userId: string,
	): Promise<{ tenantId: string; tenantName: string; role: string }[]> {
		return this.#tx
			.select({
				tenantId: member.organizationId,
				tenantName: organization.name,
				role: member.role,
			})
			.from(member)
			.innerJoin(organization, eq(organization.id, member.organizationId))
			.where(eq(member.userId, userId))
			.orderBy(asc(member.createdAt));
	}

	async findTenantIdByEmail(email: string): Promise<string | undefined> {
		const [row] = await this.#tx
			.select({ tenantId: member.organizationId })
			.from(member)
			.innerJoin(user, eq(user.id, member.userId))
			.where(eq(user.email, email))
			.limit(1);
		return row?.tenantId;
	}
}
