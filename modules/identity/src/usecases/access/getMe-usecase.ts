import type { IncomingHttpHeaders } from "node:http";
import { AppError } from "@rito/module-kit";
import type { ResolveSessionUseCase } from "./resolveSession-usecase.ts";

export class GetMeUseCase {
	readonly #resolveSession: ResolveSessionUseCase;
	readonly #emailConfigured: boolean;

	constructor(deps: {
		resolveSession: ResolveSessionUseCase;
		emailConfigured: boolean;
	}) {
		this.#resolveSession = deps.resolveSession;
		this.#emailConfigured = deps.emailConfigured;
	}

	async execute(headers: IncomingHttpHeaders) {
		const session = await this.#resolveSession.execute(headers);
		if (!session) {
			throw new AppError(
				"unauthenticated",
				"Entre na sua conta para continuar.",
			);
		}
		const { user, membership, twoFactorEnabled } = session;
		return {
			user,
			tenant: membership
				? { id: membership.tenantId, name: membership.tenantName }
				: null,
			role: membership?.role ?? null,
			twoFactorEnabled,
			emailConfigured: this.#emailConfigured,
		};
	}
}
