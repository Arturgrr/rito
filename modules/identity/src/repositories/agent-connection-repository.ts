import type { Transaction } from "@rito/db";
import { and, eq, sql } from "drizzle-orm";
import {
	oauthAccessToken,
	oauthClient,
	oauthConsent,
	oauthRefreshToken,
	user,
} from "../database/schema/index.ts";

/** Autorizações dadas a agentes de IA e os tokens delas. São tabelas globais: aqui o RLS não separa escritório. */
export class AgentConnectionRepository {
	readonly #tx: Transaction;

	constructor(tx: Transaction) {
		this.#tx = tx;
	}

	async listByUser(userId: string): Promise<
		{
			clientId: string;
			name: string | null;
			scopes: string[];
			createdAt: Date | null;
		}[]
	> {
		return this.#tx
			.select({
				clientId: oauthConsent.clientId,
				name: oauthClient.name,
				scopes: oauthConsent.scopes,
				createdAt: oauthConsent.createdAt,
			})
			.from(oauthConsent)
			.innerJoin(oauthClient, eq(oauthClient.clientId, oauthConsent.clientId))
			.where(eq(oauthConsent.userId, userId));
	}

	/** A pessoa ainda autoriza este agente, está com 2FA, e o token é desta autorização. */
	async isAuthorized(input: {
		userId: string;
		clientId: string;
		/** Quando o token foi emitido, em segundos. */
		issuedAt: number;
	}): Promise<boolean> {
		const rows = await this.#tx
			.select({ id: oauthConsent.id })
			.from(oauthConsent)
			.innerJoin(user, eq(user.id, oauthConsent.userId))
			.innerJoin(oauthClient, eq(oauthClient.clientId, oauthConsent.clientId))
			.where(
				and(
					eq(oauthConsent.userId, input.userId),
					eq(oauthConsent.clientId, input.clientId),
					eq(user.twoFactorEnabled, true),
					// Token de uma autorização desfeita não volta a valer quando a pessoa conecta de novo.
					sql`${oauthConsent.createdAt} < to_timestamp(${input.issuedAt + 1})`,
					sql`${oauthClient.disabled} is not true`,
				),
			)
			.limit(1);
		return rows.length > 0;
	}

	/** Apaga a autorização e os tokens. Diz se havia autorização. */
	async revoke(userId: string, clientId: string): Promise<boolean> {
		await this.#tx
			.delete(oauthAccessToken)
			.where(
				and(
					eq(oauthAccessToken.clientId, clientId),
					eq(oauthAccessToken.userId, userId),
				),
			);
		await this.#tx
			.delete(oauthRefreshToken)
			.where(
				and(
					eq(oauthRefreshToken.clientId, clientId),
					eq(oauthRefreshToken.userId, userId),
				),
			);
		const removed = await this.#tx
			.delete(oauthConsent)
			.where(
				and(
					eq(oauthConsent.clientId, clientId),
					eq(oauthConsent.userId, userId),
				),
			)
			.returning({ id: oauthConsent.id });
		return removed.length > 0;
	}

	/** Apaga as autorizações e os tokens de todos os agentes da pessoa. */
	async revokeAll(userId: string): Promise<void> {
		await this.#tx
			.delete(oauthAccessToken)
			.where(eq(oauthAccessToken.userId, userId));
		await this.#tx
			.delete(oauthRefreshToken)
			.where(eq(oauthRefreshToken.userId, userId));
		await this.#tx.delete(oauthConsent).where(eq(oauthConsent.userId, userId));
	}

	/** Renovação emitida antes da autorização atual é de uma conexão já desfeita. */
	async removeStaleTokens(userId: string): Promise<void> {
		await this.#tx.delete(oauthRefreshToken).where(
			and(
				eq(oauthRefreshToken.userId, userId),
				sql`exists (select 1 from ${oauthConsent}
				             where ${oauthConsent.userId} = ${oauthRefreshToken.userId}
				               and ${oauthConsent.clientId} = ${oauthRefreshToken.clientId}
				               and ${oauthConsent.createdAt} > ${oauthRefreshToken.createdAt})`,
			),
		);
	}
}
