import type { PushProvider } from "../../providers/push-provider.ts";

export class GetPushPublicKeyUseCase {
	readonly #push: PushProvider | null;

	constructor(deps: { push: PushProvider | null }) {
		this.#push = deps.push;
	}

	/** Nula se o push não foi configurado. */
	async execute(): Promise<{ publicKey: string | null }> {
		return { publicKey: this.#push?.publicKey ?? null };
	}
}
