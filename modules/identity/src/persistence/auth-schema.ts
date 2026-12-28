/**
 * Tabelas do Better Auth, geradas pela CLI `auth generate` e adaptadas ao schema `identity`.
 * Ao atualizar o Better Auth, gere de novo e compare.
 */
import { defineRelationsPart, sql } from "drizzle-orm";
import {
	boolean,
	index,
	integer,
	jsonb,
	pgSchema,
	text,
	timestamp,
	uniqueIndex,
	uuid,
} from "drizzle-orm/pg-core";

export const identitySchema = pgSchema("identity");

export const user = identitySchema.table("user", {
	id: uuid("id").default(sql`uuidv7()`).primaryKey(),
	name: text("name").notNull(),
	email: text("email").notNull().unique(),
	emailVerified: boolean("email_verified").default(false).notNull(),
	image: text("image"),
	createdAt: timestamp("created_at", { withTimezone: true })
		.defaultNow()
		.notNull(),
	updatedAt: timestamp("updated_at", { withTimezone: true })
		.defaultNow()
		.$onUpdate(() => /* @__PURE__ */ new Date())
		.notNull(),
	twoFactorEnabled: boolean("two_factor_enabled").default(false),
});

export const session = identitySchema.table(
	"session",
	{
		id: uuid("id").default(sql`uuidv7()`).primaryKey(),
		expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
		token: text("token").notNull().unique(),
		createdAt: timestamp("created_at", { withTimezone: true })
			.defaultNow()
			.notNull(),
		updatedAt: timestamp("updated_at", { withTimezone: true })
			.$onUpdate(() => /* @__PURE__ */ new Date())
			.notNull(),
		ipAddress: text("ip_address"),
		userAgent: text("user_agent"),
		userId: uuid("user_id")
			.notNull()
			.references(() => user.id, { onDelete: "cascade" }),
		activeOrganizationId: text("active_organization_id"),
		twoFactorVerified: boolean("two_factor_verified").default(false).notNull(),
	},
	(table) => [index("session_userId_idx").on(table.userId)],
);

export const account = identitySchema.table(
	"account",
	{
		id: uuid("id").default(sql`uuidv7()`).primaryKey(),
		accountId: text("account_id").notNull(),
		providerId: text("provider_id").notNull(),
		userId: uuid("user_id")
			.notNull()
			.references(() => user.id, { onDelete: "cascade" }),
		accessToken: text("access_token"),
		refreshToken: text("refresh_token"),
		idToken: text("id_token"),
		accessTokenExpiresAt: timestamp("access_token_expires_at", {
			withTimezone: true,
		}),
		refreshTokenExpiresAt: timestamp("refresh_token_expires_at", {
			withTimezone: true,
		}),
		scope: text("scope"),
		password: text("password"),
		createdAt: timestamp("created_at", { withTimezone: true })
			.defaultNow()
			.notNull(),
		updatedAt: timestamp("updated_at", { withTimezone: true })
			.$onUpdate(() => /* @__PURE__ */ new Date())
			.notNull(),
	},
	(table) => [index("account_userId_idx").on(table.userId)],
);

export const verification = identitySchema.table(
	"verification",
	{
		id: uuid("id").default(sql`uuidv7()`).primaryKey(),
		identifier: text("identifier").notNull(),
		value: text("value").notNull(),
		expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
		createdAt: timestamp("created_at", { withTimezone: true })
			.defaultNow()
			.notNull(),
		updatedAt: timestamp("updated_at", { withTimezone: true })
			.defaultNow()
			.$onUpdate(() => /* @__PURE__ */ new Date())
			.notNull(),
	},
	(table) => [index("verification_identifier_idx").on(table.identifier)],
);

export const twoFactor = identitySchema.table(
	"two_factor",
	{
		id: uuid("id").default(sql`uuidv7()`).primaryKey(),
		secret: text("secret").notNull(),
		backupCodes: text("backup_codes").notNull(),
		userId: uuid("user_id")
			.notNull()
			.references(() => user.id, { onDelete: "cascade" }),
		verified: boolean("verified").default(true),
		failedVerificationCount: integer("failed_verification_count").default(0),
		lockedUntil: timestamp("locked_until", { withTimezone: true }),
	},
	(table) => [
		index("twoFactor_secret_idx").on(table.secret),
		index("twoFactor_userId_idx").on(table.userId),
	],
);

export const organization = identitySchema.table("organization", {
	id: uuid("id").default(sql`uuidv7()`).primaryKey(),
	name: text("name").notNull(),
	slug: text("slug").notNull().unique(),
	logo: text("logo"),
	createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
	metadata: text("metadata"),
});

export const member = identitySchema.table(
	"member",
	{
		id: uuid("id").default(sql`uuidv7()`).primaryKey(),
		organizationId: uuid("organization_id")
			.notNull()
			.references(() => organization.id, { onDelete: "cascade" }),
		userId: uuid("user_id")
			.notNull()
			.references(() => user.id, { onDelete: "cascade" }),
		role: text("role").default("member").notNull(),
		createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
	},
	(table) => [
		index("member_organizationId_idx").on(table.organizationId),
		index("member_userId_idx").on(table.userId),
	],
);

export const invitation = identitySchema.table(
	"invitation",
	{
		id: uuid("id").default(sql`uuidv7()`).primaryKey(),
		organizationId: uuid("organization_id")
			.notNull()
			.references(() => organization.id, { onDelete: "cascade" }),
		email: text("email").notNull(),
		role: text("role"),
		status: text("status").default("pending").notNull(),
		expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
		createdAt: timestamp("created_at", { withTimezone: true })
			.defaultNow()
			.notNull(),
		inviterId: uuid("inviter_id")
			.notNull()
			.references(() => user.id, { onDelete: "cascade" }),
	},
	(table) => [
		index("invitation_organizationId_idx").on(table.organizationId),
		index("invitation_email_idx").on(table.email),
	],
);

export const jwks = identitySchema.table("jwks", {
	id: uuid("id").default(sql`uuidv7()`).primaryKey(),
	publicKey: text("public_key").notNull(),
	privateKey: text("private_key").notNull(),
	createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
	expiresAt: timestamp("expires_at", { withTimezone: true }),
	alg: text("alg"),
	crv: text("crv"),
});

export const oauthClient = identitySchema.table(
	"oauth_client",
	{
		id: uuid("id").default(sql`uuidv7()`).primaryKey(),
		clientId: text("client_id").notNull().unique(),
		clientSecret: text("client_secret"),
		clientDiscoveryId: text("client_discovery_id"),
		disabled: boolean("disabled").default(false),
		skipConsent: boolean("skip_consent"),
		enableEndSession: boolean("enable_end_session"),
		subjectType: text("subject_type"),
		scopes: text("scopes").array(),
		clientCredentialsScopes: text("client_credentials_scopes")
			.array()
			.default([]),
		userId: uuid("user_id").references(() => user.id, { onDelete: "cascade" }),
		createdAt: timestamp("created_at", { withTimezone: true }),
		updatedAt: timestamp("updated_at", { withTimezone: true }),
		name: text("name"),
		uri: text("uri"),
		icon: text("icon"),
		contacts: text("contacts").array(),
		tos: text("tos"),
		policy: text("policy"),
		softwareId: text("software_id"),
		softwareVersion: text("software_version"),
		softwareStatement: text("software_statement"),
		redirectUris: text("redirect_uris").array().notNull(),
		postLogoutRedirectUris: text("post_logout_redirect_uris").array(),
		backchannelLogoutUri: text("backchannel_logout_uri"),
		backchannelLogoutSessionRequired: boolean(
			"backchannel_logout_session_required",
		),
		tokenEndpointAuthMethod: text("token_endpoint_auth_method"),
		applicationType: text("application_type"),
		jwks: text("jwks"),
		jwksUri: text("jwks_uri"),
		grantTypes: text("grant_types").array(),
		responseTypes: text("response_types").array(),
		requirePKCE: boolean("require_pkce"),
		dpopBoundAccessTokens: boolean("dpop_bound_access_tokens").default(false),
		referenceId: text("reference_id"),
		metadata: jsonb("metadata"),
	},
	(table) => [index("oauthClient_userId_idx").on(table.userId)],
);

export const oauthResource = identitySchema.table("oauth_resource", {
	id: uuid("id").default(sql`uuidv7()`).primaryKey(),
	identifier: text("identifier").notNull().unique(),
	name: text("name").notNull(),
	accessTokenTtl: integer("access_token_ttl"),
	refreshTokenTtl: integer("refresh_token_ttl"),
	signingAlgorithm: text("signing_algorithm"),
	signingKeyId: text("signing_key_id"),
	allowedScopes: text("allowed_scopes").array(),
	customClaims: jsonb("custom_claims"),
	dpopBoundAccessTokensRequired: boolean(
		"dpop_bound_access_tokens_required",
	).default(false),
	disabled: boolean("disabled").default(false),
	createdAt: timestamp("created_at", { withTimezone: true }),
	updatedAt: timestamp("updated_at", { withTimezone: true }),
	policyVersion: integer("policy_version").default(1),
	metadata: jsonb("metadata"),
});

export const oauthClientResource = identitySchema.table(
	"oauth_client_resource",
	{
		id: uuid("id").default(sql`uuidv7()`).primaryKey(),
		clientId: text("client_id")
			.notNull()
			.references(() => oauthClient.clientId, { onDelete: "cascade" }),
		resourceId: text("resource_id")
			.notNull()
			.references(() => oauthResource.identifier, { onDelete: "cascade" }),
		metadata: jsonb("metadata"),
		createdAt: timestamp("created_at", { withTimezone: true }),
	},
	(table) => [
		uniqueIndex("oauthClientResource_clientId_resourceId_uidx").on(
			table.clientId,
			table.resourceId,
		),
		index("oauthClientResource_clientId_idx").on(table.clientId),
		index("oauthClientResource_resourceId_idx").on(table.resourceId),
	],
);

export const oauthRefreshToken = identitySchema.table(
	"oauth_refresh_token",
	{
		id: uuid("id").default(sql`uuidv7()`).primaryKey(),
		token: text("token").notNull().unique(),
		clientId: text("client_id")
			.notNull()
			.references(() => oauthClient.clientId, { onDelete: "cascade" }),
		sessionId: uuid("session_id").references(() => session.id, {
			onDelete: "set null",
		}),
		userId: uuid("user_id")
			.notNull()
			.references(() => user.id, { onDelete: "cascade" }),
		referenceId: text("reference_id"),
		authorizationCodeId: text("authorization_code_id"),
		resources: text("resources").array(),
		requestedUserInfoClaims: text("requested_user_info_claims").array(),
		expiresAt: timestamp("expires_at", { withTimezone: true }),
		createdAt: timestamp("created_at", { withTimezone: true }),
		revoked: timestamp("revoked", { withTimezone: true }),
		rotatedAt: timestamp("rotated_at", { withTimezone: true }),
		rotationReplayResponse: text("rotation_replay_response"),
		rotationReplayExpiresAt: timestamp("rotation_replay_expires_at", {
			withTimezone: true,
		}),
		authTime: timestamp("auth_time", { withTimezone: true }),
		confirmation: jsonb("confirmation"),
		scopes: text("scopes").array().notNull(),
	},
	(table) => [
		index("oauthRefreshToken_clientId_idx").on(table.clientId),
		index("oauthRefreshToken_sessionId_idx").on(table.sessionId),
		index("oauthRefreshToken_userId_idx").on(table.userId),
		index("oauthRefreshToken_authorizationCodeId_idx").on(
			table.authorizationCodeId,
		),
	],
);

export const oauthAccessToken = identitySchema.table(
	"oauth_access_token",
	{
		id: uuid("id").default(sql`uuidv7()`).primaryKey(),
		token: text("token").unique(),
		clientId: text("client_id")
			.notNull()
			.references(() => oauthClient.clientId, { onDelete: "cascade" }),
		sessionId: uuid("session_id").references(() => session.id, {
			onDelete: "set null",
		}),
		userId: uuid("user_id").references(() => user.id, { onDelete: "cascade" }),
		referenceId: text("reference_id"),
		authorizationCodeId: text("authorization_code_id"),
		resources: text("resources").array(),
		requestedUserInfoClaims: text("requested_user_info_claims").array(),
		refreshId: uuid("refresh_id").references(() => oauthRefreshToken.id, {
			onDelete: "cascade",
		}),
		expiresAt: timestamp("expires_at", { withTimezone: true }),
		createdAt: timestamp("created_at", { withTimezone: true }),
		revoked: timestamp("revoked", { withTimezone: true }),
		confirmation: jsonb("confirmation"),
		scopes: text("scopes").array().notNull(),
	},
	(table) => [
		index("oauthAccessToken_clientId_idx").on(table.clientId),
		index("oauthAccessToken_sessionId_idx").on(table.sessionId),
		index("oauthAccessToken_userId_idx").on(table.userId),
		index("oauthAccessToken_authorizationCodeId_idx").on(
			table.authorizationCodeId,
		),
		index("oauthAccessToken_refreshId_idx").on(table.refreshId),
	],
);

export const oauthConsent = identitySchema.table(
	"oauth_consent",
	{
		id: uuid("id").default(sql`uuidv7()`).primaryKey(),
		clientId: text("client_id")
			.notNull()
			.references(() => oauthClient.clientId, { onDelete: "cascade" }),
		userId: uuid("user_id").references(() => user.id, { onDelete: "cascade" }),
		referenceId: text("reference_id"),
		resources: text("resources").array(),
		requestedUserInfoClaims: text("requested_user_info_claims").array(),
		scopes: text("scopes").array().notNull(),
		createdAt: timestamp("created_at", { withTimezone: true }),
		updatedAt: timestamp("updated_at", { withTimezone: true }),
	},
	(table) => [
		index("oauthConsent_clientId_idx").on(table.clientId),
		index("oauthConsent_userId_idx").on(table.userId),
	],
);

export const oauthClientAssertion = identitySchema.table(
	"oauth_client_assertion",
	{
		id: uuid("id").default(sql`uuidv7()`).primaryKey(),
		expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
	},
);

export const authRelations = defineRelationsPart(
	{
		user,
		session,
		account,
		verification,
		twoFactor,
		organization,
		member,
		invitation,
		jwks,
		oauthClient,
		oauthResource,
		oauthClientResource,
		oauthRefreshToken,
		oauthAccessToken,
		oauthConsent,
		oauthClientAssertion,
	},
	(r) => ({
		user: {
			sessions: r.many.session({
				from: r.user.id,
				to: r.session.userId,
			}),
			accounts: r.many.account({
				from: r.user.id,
				to: r.account.userId,
			}),
			twoFactors: r.many.twoFactor({
				from: r.user.id,
				to: r.twoFactor.userId,
			}),
			members: r.many.member({
				from: r.user.id,
				to: r.member.userId,
			}),
			invitations: r.many.invitation({
				from: r.user.id,
				to: r.invitation.inviterId,
			}),
			oauthClients: r.many.oauthClient({
				from: r.user.id,
				to: r.oauthClient.userId,
			}),
			oauthRefreshTokens: r.many.oauthRefreshToken({
				from: r.user.id,
				to: r.oauthRefreshToken.userId,
			}),
			oauthAccessTokens: r.many.oauthAccessToken({
				from: r.user.id,
				to: r.oauthAccessToken.userId,
			}),
			oauthConsents: r.many.oauthConsent({
				from: r.user.id,
				to: r.oauthConsent.userId,
			}),
		},
		session: {
			user: r.one.user({
				from: r.session.userId,
				to: r.user.id,
			}),
			oauthRefreshTokens: r.many.oauthRefreshToken({
				from: r.session.id,
				to: r.oauthRefreshToken.sessionId,
			}),
			oauthAccessTokens: r.many.oauthAccessToken({
				from: r.session.id,
				to: r.oauthAccessToken.sessionId,
			}),
		},
		account: {
			user: r.one.user({
				from: r.account.userId,
				to: r.user.id,
			}),
		},
		twoFactor: {
			user: r.one.user({
				from: r.twoFactor.userId,
				to: r.user.id,
			}),
		},
		organization: {
			members: r.many.member({
				from: r.organization.id,
				to: r.member.organizationId,
			}),
			invitations: r.many.invitation({
				from: r.organization.id,
				to: r.invitation.organizationId,
			}),
		},
		member: {
			organization: r.one.organization({
				from: r.member.organizationId,
				to: r.organization.id,
			}),
			user: r.one.user({
				from: r.member.userId,
				to: r.user.id,
			}),
		},
		invitation: {
			organization: r.one.organization({
				from: r.invitation.organizationId,
				to: r.organization.id,
			}),
			user: r.one.user({
				from: r.invitation.inviterId,
				to: r.user.id,
			}),
		},
		oauthClient: {
			user: r.one.user({
				from: r.oauthClient.userId,
				to: r.user.id,
			}),
			oauthClientResources: r.many.oauthClientResource({
				from: r.oauthClient.clientId,
				to: r.oauthClientResource.clientId,
			}),
			oauthRefreshTokens: r.many.oauthRefreshToken({
				from: r.oauthClient.clientId,
				to: r.oauthRefreshToken.clientId,
			}),
			oauthAccessTokens: r.many.oauthAccessToken({
				from: r.oauthClient.clientId,
				to: r.oauthAccessToken.clientId,
			}),
			oauthConsents: r.many.oauthConsent({
				from: r.oauthClient.clientId,
				to: r.oauthConsent.clientId,
			}),
		},
		oauthResource: {
			oauthClientResources: r.many.oauthClientResource({
				from: r.oauthResource.identifier,
				to: r.oauthClientResource.resourceId,
			}),
		},
		oauthClientResource: {
			oauthClient: r.one.oauthClient({
				from: r.oauthClientResource.clientId,
				to: r.oauthClient.clientId,
			}),
			oauthResource: r.one.oauthResource({
				from: r.oauthClientResource.resourceId,
				to: r.oauthResource.identifier,
			}),
		},
		oauthRefreshToken: {
			oauthClient: r.one.oauthClient({
				from: r.oauthRefreshToken.clientId,
				to: r.oauthClient.clientId,
			}),
			session: r.one.session({
				from: r.oauthRefreshToken.sessionId,
				to: r.session.id,
			}),
			user: r.one.user({
				from: r.oauthRefreshToken.userId,
				to: r.user.id,
			}),
			oauthAccessTokens: r.many.oauthAccessToken({
				from: r.oauthRefreshToken.id,
				to: r.oauthAccessToken.refreshId,
			}),
		},
		oauthAccessToken: {
			oauthClient: r.one.oauthClient({
				from: r.oauthAccessToken.clientId,
				to: r.oauthClient.clientId,
			}),
			session: r.one.session({
				from: r.oauthAccessToken.sessionId,
				to: r.session.id,
			}),
			user: r.one.user({
				from: r.oauthAccessToken.userId,
				to: r.user.id,
			}),
			oauthRefreshToken: r.one.oauthRefreshToken({
				from: r.oauthAccessToken.refreshId,
				to: r.oauthRefreshToken.id,
			}),
		},
		oauthConsent: {
			oauthClient: r.one.oauthClient({
				from: r.oauthConsent.clientId,
				to: r.oauthClient.clientId,
			}),
			user: r.one.user({
				from: r.oauthConsent.userId,
				to: r.user.id,
			}),
		},
	}),
);
