import { timingSafeEqual } from "node:crypto";
import type {
	IdentityApi,
	Member,
	OabRegistration,
	TenantSummary,
} from "@rito/contracts";
import { oabRegistration, oabRegistrationAdded } from "@rito/contracts";
import type { ModuleDb } from "@rito/db";
import {
	AppError,
	assertHuman,
	assertRole,
	notFound,
	type RequestContext,
	type Role,
	systemContext,
} from "@rito/module-kit";
import { and, asc, eq, sql } from "drizzle-orm";
import {
	account,
	member,
	oabRegistrations,
	oauthAccessToken,
	oauthClient,
	oauthConsent,
	oauthRefreshToken,
	organization,
	session,
	twoFactor,
	user,
	verification,
} from "../database/schema/index.ts";

export interface SetupInput {
	setupToken: string;
	officeName: string;
	name: string;
	email: string;
	password: string;
}

export interface AgentConnection {
	clientId: string;
	name: string;
	scopes: string[];
	connectedAt: string | null;
}

export interface Membership {
	tenantId: string;
	tenantName: string;
	role: Role;
}

/** Consultas de antes do login não têm escritório; este valor só abre a transação. */
const NO_TENANT = "00000000-0000-0000-0000-000000000000";

export function createIdentityService(input: {
	db: ModuleDb;
	setupToken: string | undefined;
	hashPassword: (password: string) => Promise<string>;
}) {
	const { db } = input;
	const anonymous = () => systemContext(NO_TENANT, "identity");

	async function membershipOf(
		userId: string,
		tenantId?: string | null,
	): Promise<Membership | null> {
		return db.run(anonymous(), async ({ tx }) => {
			const rows = await tx
				.select({
					tenantId: member.organizationId,
					tenantName: organization.name,
					role: member.role,
				})
				.from(member)
				.innerJoin(organization, eq(organization.id, member.organizationId))
				.where(eq(member.userId, userId))
				.orderBy(asc(member.createdAt));
			const chosen = tenantId
				? rows.find((row) => row.tenantId === tenantId)
				: rows[0];
			return chosen ? { ...chosen, role: toRole(chosen.role) } : null;
		});
	}

	async function tenantOf(email: string): Promise<string> {
		const [row] = await db.run(anonymous(), ({ tx }) =>
			tx
				.select({ tenantId: member.organizationId })
				.from(member)
				.innerJoin(user, eq(user.id, member.userId))
				.where(eq(user.email, email.trim().toLowerCase()))
				.limit(1),
		);
		if (!row) throw notFound("Conta");
		return row.tenantId;
	}

	const api: IdentityApi = {
		listActiveTenants: () =>
			db.run(anonymous(), ({ tx }) =>
				tx
					.select({ id: organization.id, name: organization.name })
					.from(organization)
					.orderBy(asc(organization.createdAt)),
			),
		async getTenant(ctx): Promise<TenantSummary> {
			const [row] = await db.run(ctx, ({ tx }) =>
				tx
					.select({ id: organization.id, name: organization.name })
					.from(organization)
					.where(eq(organization.id, ctx.tenantId)),
			);
			if (!row) throw notFound("Escritório");
			return row;
		},
		async listMembers(ctx): Promise<Member[]> {
			const rows = await db.run(ctx, ({ tx }) =>
				tx
					.select({
						userId: user.id,
						name: user.name,
						email: user.email,
						role: member.role,
					})
					.from(member)
					.innerJoin(user, eq(user.id, member.userId))
					.where(eq(member.organizationId, ctx.tenantId))
					.orderBy(asc(user.name)),
			);
			return rows.map((row) => ({ ...row, role: toRole(row.role) }));
		},
		async listOabRegistrations(ctx): Promise<OabRegistration[]> {
			const rows = await db.run(ctx, ({ tx }) =>
				tx.select().from(oabRegistrations).orderBy(asc(oabRegistrations.id)),
			);
			return rows.map((row) => oabRegistration.parse(row));
		},
	};

	return {
		api,
		membershipOf,

		async setupStatus() {
			const users = await db.run(anonymous(), ({ tx }) =>
				tx.select({ id: user.id }).from(user).limit(1),
			);
			return { needed: users.length === 0 };
		},

		/** Cria o primeiro usuário e o escritório. Só funciona com o banco vazio e o token do servidor. */
		async setup(data: SetupInput): Promise<void> {
			if (!input.setupToken || !sameText(data.setupToken, input.setupToken)) {
				throw new AppError("forbidden", "Código de instalação inválido.");
			}
			const password = await input.hashPassword(data.password);
			await db.run(anonymous(), async ({ tx }) => {
				// Dois envios ao mesmo tempo não podem criar dois donos.
				await tx.execute(
					sql`select pg_advisory_xact_lock(hashtext('identity.setup'))`,
				);
				const existing = await tx.select({ id: user.id }).from(user).limit(1);
				if (existing.length > 0) {
					throw new AppError("conflict", "O Rito já foi configurado.");
				}
				const now = new Date();
				const [createdUser] = await tx
					.insert(user)
					.values({
						name: data.name,
						email: data.email.toLowerCase(),
						emailVerified: true,
					})
					.returning({ id: user.id });
				const [office] = await tx
					.insert(organization)
					.values({ name: data.officeName, slug: "principal", createdAt: now })
					.returning({ id: organization.id });
				if (!createdUser || !office) throw new Error("setup insert failed");
				await tx.insert(account).values({
					accountId: createdUser.id,
					providerId: "credential",
					userId: createdUser.id,
					password,
					updatedAt: now,
				});
				await tx.insert(member).values({
					organizationId: office.id,
					userId: createdUser.id,
					role: "owner",
					createdAt: now,
				});
			});
		},

		async addOabRegistration(
			ctx: RequestContext,
			data: Pick<OabRegistration, "lawyerName" | "number" | "state">,
		): Promise<OabRegistration> {
			assertHuman(ctx, "oab_registration.create");
			assertRole(ctx, ["owner", "admin"]);
			const { userId } = ctx.actor;
			return db.run(ctx, async ({ tx, publish, audit }) => {
				const [row] = await tx
					.insert(oabRegistrations)
					.values({ ...data, tenantId: ctx.tenantId, userId })
					.onConflictDoNothing()
					.returning();
				if (!row)
					throw new AppError("conflict", "Esta OAB já está cadastrada.");
				const created = oabRegistration.parse(row);
				await publish(oabRegistrationAdded, {
					registrationId: created.id,
					number: created.number,
					state: created.state,
				});
				await audit({
					action: "oab_registration.created",
					entityType: "oab_registration",
					entityId: created.id,
					summary: `OAB ${created.state} ${created.number} passou a ser monitorada.`,
				});
				return created;
			});
		},

		async removeOabRegistration(ctx: RequestContext, id: string) {
			assertHuman(ctx, "oab_registration.delete");
			assertRole(ctx, ["owner", "admin"]);
			await db.run(ctx, async ({ tx, audit }) => {
				const [row] = await tx
					.delete(oabRegistrations)
					.where(eq(oabRegistrations.id, id))
					.returning();
				if (!row) throw notFound("OAB");
				await audit({
					action: "oab_registration.deleted",
					entityType: "oab_registration",
					entityId: id,
					summary: `OAB ${row.state} ${row.number} deixou de ser monitorada.`,
				});
			});
		},

		async listAgentConnections(
			ctx: RequestContext,
		): Promise<AgentConnection[]> {
			assertHuman(ctx, "agent_connection.list");
			const { userId } = ctx.actor;
			const rows = await db.run(ctx, ({ tx }) =>
				tx
					.select({
						clientId: oauthConsent.clientId,
						name: oauthClient.name,
						scopes: oauthConsent.scopes,
						createdAt: oauthConsent.createdAt,
					})
					.from(oauthConsent)
					.innerJoin(
						oauthClient,
						eq(oauthClient.clientId, oauthConsent.clientId),
					)
					.where(eq(oauthConsent.userId, userId)),
			);
			return rows.map((row) => ({
				clientId: row.clientId,
				name: row.name ?? "Agente sem nome",
				scopes: row.scopes,
				connectedAt: row.createdAt?.toISOString() ?? null,
			}));
		},

		/** Vale na hora: cada chamada do agente confere se a autorização ainda existe. */
		async revokeAgentConnection(ctx: RequestContext, clientId: string) {
			assertHuman(ctx, "agent_connection.revoke");
			const { userId } = ctx.actor;
			await db.run(ctx, async ({ tx, audit }) => {
				await tx
					.delete(oauthAccessToken)
					.where(
						and(
							eq(oauthAccessToken.clientId, clientId),
							eq(oauthAccessToken.userId, userId),
						),
					);
				await tx
					.delete(oauthRefreshToken)
					.where(
						and(
							eq(oauthRefreshToken.clientId, clientId),
							eq(oauthRefreshToken.userId, userId),
						),
					);
				const removed = await tx
					.delete(oauthConsent)
					.where(
						and(
							eq(oauthConsent.clientId, clientId),
							eq(oauthConsent.userId, userId),
						),
					)
					.returning({ id: oauthConsent.id });
				if (removed.length === 0) throw notFound("Conexão");
				await audit({
					action: "agent_connection.revoked",
					entityType: "agent_connection",
					entityId: null,
					summary: "Acesso de um agente de IA foi revogado.",
				});
			});
		},

		/** Derruba quem entrou antes de a conta ficar mais protegida. A pessoa conecta o agente de novo. */
		async revokeAccess(userId: string, options: { sessions: boolean }) {
			await db.run(anonymous(), async ({ tx }) => {
				await tx
					.delete(oauthAccessToken)
					.where(eq(oauthAccessToken.userId, userId));
				await tx
					.delete(oauthRefreshToken)
					.where(eq(oauthRefreshToken.userId, userId));
				await tx.delete(oauthConsent).where(eq(oauthConsent.userId, userId));
				if (options.sessions) {
					await tx.delete(session).where(eq(session.userId, userId));
				}
			});
		},

		/** Renovação emitida antes da autorização atual é de uma conexão já desfeita. */
		async dropStaleAgentTokens(userId: string) {
			await db.run(anonymous(), ({ tx }) =>
				tx.delete(oauthRefreshToken).where(
					and(
						eq(oauthRefreshToken.userId, userId),
						sql`exists (select 1 from ${oauthConsent}
						             where ${oauthConsent.userId} = ${oauthRefreshToken.userId}
						               and ${oauthConsent.clientId} = ${oauthRefreshToken.clientId}
						               and ${oauthConsent.createdAt} > ${oauthRefreshToken.createdAt})`,
					),
				),
			);
		},

		/**
		 * Último recurso de quem perdeu a senha ou o celular do 2FA. Só o terminal do servidor chama isto.
		 * A conta volta a ter só senha, e assim não abre nada até ativar o 2FA de novo.
		 */
		async recoverAccess(email: string, newPassword: string): Promise<void> {
			const password = await input.hashPassword(newPassword);
			const tenantId = await tenantOf(email);
			const ctx = systemContext(tenantId, "recover-access");
			await db.run(ctx, async ({ tx, audit }) => {
				const [found] = await tx
					.update(user)
					.set({ twoFactorEnabled: false })
					.where(eq(user.email, email.trim().toLowerCase()))
					.returning({ id: user.id });
				if (!found) throw notFound("Conta");
				await tx
					.update(account)
					.set({ password })
					.where(
						and(
							eq(account.userId, found.id),
							eq(account.providerId, "credential"),
						),
					);
				await tx.delete(twoFactor).where(eq(twoFactor.userId, found.id));
				await tx.delete(session).where(eq(session.userId, found.id));
				await tx
					.delete(oauthAccessToken)
					.where(eq(oauthAccessToken.userId, found.id));
				await tx
					.delete(oauthRefreshToken)
					.where(eq(oauthRefreshToken.userId, found.id));
				await tx.delete(oauthConsent).where(eq(oauthConsent.userId, found.id));
				// Um link de nova senha pedido antes ainda abriria a conta, agora sem 2FA.
				await tx.delete(verification).where(eq(verification.value, found.id));
				await audit({
					action: "account.recovered",
					entityType: "user",
					entityId: found.id,
					summary:
						"Acesso recuperado pelo terminal do servidor: senha trocada e 2FA desligado.",
				});
			});
		},

		/** Contexto de um agente de IA, ou `null` se a pessoa revogou o acesso ou está sem 2FA. */
		async agentContext(input: {
			userId: string;
			clientId: string;
			requestId: string;
			/** Quando o token foi emitido, em segundos. */
			issuedAt: number;
		}): Promise<RequestContext | null> {
			const allowed = await db.run(anonymous(), ({ tx }) =>
				tx
					.select({ id: oauthConsent.id })
					.from(oauthConsent)
					.innerJoin(user, eq(user.id, oauthConsent.userId))
					.innerJoin(
						oauthClient,
						eq(oauthClient.clientId, oauthConsent.clientId),
					)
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
					.limit(1),
			);
			if (allowed.length === 0) return null;
			const membership = await membershipOf(input.userId);
			if (!membership) return null;
			return {
				tenantId: membership.tenantId,
				requestId: input.requestId,
				actor: {
					kind: "agent",
					userId: input.userId,
					role: membership.role,
					clientId: input.clientId,
				},
			};
		},
	};
}

export type IdentityService = ReturnType<typeof createIdentityService>;

function toRole(value: string): Role {
	return value === "owner" || value === "admin" ? value : "member";
}

function sameText(a: string, b: string): boolean {
	const left = Buffer.from(a);
	const right = Buffer.from(b);
	return left.length === right.length && timingSafeEqual(left, right);
}
