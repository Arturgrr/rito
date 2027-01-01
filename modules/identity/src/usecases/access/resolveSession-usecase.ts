import type { IncomingHttpHeaders } from "node:http";
import { type Auth, fromNodeHeaders } from "@rito/auth";
import type {
	GetMembershipUseCase,
	Membership,
} from "./getMembership-usecase.ts";

export interface ResolvedSession {
	user: { id: string; name: string; email: string };
	twoFactorEnabled: boolean;
	membership: Membership | null;
}

/** Quem está conectado, ou `null`. Com 2FA ativo, só vale a sessão que passou por ele. */
export class ResolveSessionUseCase {
	readonly #auth: Auth;
	readonly #getMembership: GetMembershipUseCase;

	constructor(deps: { auth: Auth; getMembership: GetMembershipUseCase }) {
		this.#auth = deps.auth;
		this.#getMembership = deps.getMembership;
	}

	async execute(headers: IncomingHttpHeaders): Promise<ResolvedSession | null> {
		const found = await this.#auth.api.getSession({
			headers: fromNodeHeaders(headers),
		});
		if (!found) return null;
		const twoFactorEnabled = found.user.twoFactorEnabled === true;
		if (twoFactorEnabled && !found.session.twoFactorVerified) return null;
		return {
			user: {
				id: found.user.id,
				name: found.user.name,
				email: found.user.email,
			},
			twoFactorEnabled,
			membership: await this.#getMembership.execute(
				found.user.id,
				found.session.activeOrganizationId,
			),
		};
	}
}
