import { randomUUID } from "node:crypto";
import { AppError } from "./errors.ts";

export type Role = "owner" | "admin" | "member";

export type Actor =
	| { kind: "user"; userId: string; role: Role }
	/** Agente de IA conectado por MCP em nome de um usuário. Só lê e cria rascunhos/propostas. */
	| { kind: "agent"; userId: string; role: Role; clientId: string }
	/** Rotina do próprio Rito (consulta ao DJEN, avisos, eventos). */
	| { kind: "system"; job: string };

/** Acompanha toda chamada: diz de qual escritório são os dados e quem está agindo. */
export interface RequestContext {
	readonly tenantId: string;
	readonly actor: Actor;
	readonly requestId: string;
}

export function systemContext(tenantId: string, job: string): RequestContext {
	return {
		tenantId,
		actor: { kind: "system", job },
		requestId: randomUUID(),
	};
}

export function actorUserId(ctx: RequestContext): string | null {
	return ctx.actor.kind === "system" ? null : ctx.actor.userId;
}

/**
 * Trava de ação crítica: só uma pessoa logada passa. Agente de IA e rotina automática são recusados.
 * Todo caso de uso crítico começa por aqui (lista em AGENTS.md, seção "Ações críticas").
 */
export function assertHuman(
	ctx: RequestContext,
	action: string,
): asserts ctx is RequestContext & {
	actor: Extract<Actor, { kind: "user" }>;
} {
	if (ctx.actor.kind === "user") return;
	throw new AppError(
		"human_required",
		"Esta ação só pode ser feita por uma pessoa, dentro do Rito.",
		{ action },
	);
}

/** Recusa agentes, mas permite rotinas do sistema. */
export function assertNotAgent(ctx: RequestContext, action: string): void {
	if (ctx.actor.kind !== "agent") return;
	throw new AppError(
		"human_required",
		"Agentes de IA não podem fazer esta ação.",
		{ action },
	);
}

export function assertRole(
	ctx: RequestContext,
	allowed: readonly Role[],
): void {
	if (ctx.actor.kind === "system") return;
	if (allowed.includes(ctx.actor.role)) return;
	throw new AppError("forbidden", "Seu acesso não permite esta ação.");
}
