import type { Transaction } from "@rito/db";
import { and, eq, sql } from "drizzle-orm";
import {
	account,
	session,
	twoFactor,
	user,
	verification,
} from "../database/schema/index.ts";

/** Usuário, senha, 2FA e sessões. O login em si é do Better Auth, que usa as mesmas tabelas. */
export class UserRepository {
	readonly #tx: Transaction;

	constructor(tx: Transaction) {
		this.#tx = tx;
	}

	/** Dois envios ao mesmo tempo não podem criar dois donos. Vale até o fim da transação. */
	async lockSetup(): Promise<void> {
		await this.#tx.execute(
			sql`select pg_advisory_xact_lock(hashtext('identity.setup'))`,
		);
	}

	async hasAny(): Promise<boolean> {
		const rows = await this.#tx.select({ id: user.id }).from(user).limit(1);
		return rows.length > 0;
	}

	/** Usuário com e-mail já conferido. Devolve o id. */
	async create(data: { name: string; email: string }): Promise<string> {
		const [row] = await this.#tx
			.insert(user)
			.values({ ...data, emailVerified: true })
			.returning({ id: user.id });
		if (!row) throw new Error("user insert returned nothing");
		return row.id;
	}

	async createPassword(
		userId: string,
		password: string,
		at: Date,
	): Promise<void> {
		await this.#tx.insert(account).values({
			accountId: userId,
			providerId: "credential",
			userId,
			password,
			updatedAt: at,
		});
	}

	async replacePassword(userId: string, password: string): Promise<void> {
		await this.#tx
			.update(account)
			.set({ password })
			.where(
				and(eq(account.userId, userId), eq(account.providerId, "credential")),
			);
	}

	/** Devolve o id, ou `undefined` se não há conta com este e-mail. */
	async disableTwoFactorByEmail(email: string): Promise<string | undefined> {
		const [row] = await this.#tx
			.update(user)
			.set({ twoFactorEnabled: false })
			.where(eq(user.email, email))
			.returning({ id: user.id });
		return row?.id;
	}

	async removeTwoFactor(userId: string): Promise<void> {
		await this.#tx.delete(twoFactor).where(eq(twoFactor.userId, userId));
	}

	async removeSessions(userId: string): Promise<void> {
		await this.#tx.delete(session).where(eq(session.userId, userId));
	}

	/** Links já enviados, como o de nova senha. */
	async removeVerifications(userId: string): Promise<void> {
		await this.#tx.delete(verification).where(eq(verification.value, userId));
	}
}
