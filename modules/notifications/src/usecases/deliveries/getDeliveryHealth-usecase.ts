import type { ModuleHealth } from "@rito/module-kit";
import type { EmailProvider } from "../../providers/email-provider.ts";
import type { PushProvider } from "../../providers/push-provider.ts";

export class GetDeliveryHealthUseCase {
	readonly #email: EmailProvider;
	readonly #push: PushProvider | null;

	constructor(deps: { email: EmailProvider; push: PushProvider | null }) {
		this.#email = deps.email;
		this.#push = deps.push;
	}

	async execute(): Promise<ModuleHealth> {
		if (!this.#email.configured) {
			return {
				status: "degraded",
				detail: `E-mail não configurado: lembretes e resumo da manhã não saem por e-mail. Os avisos aparecem ${this.#push ? "no Rito e por push" : "só dentro do Rito"}.`,
			};
		}
		if (this.#email.failing) {
			return {
				status: "degraded",
				detail:
					"O último e-mail não saiu. O Rito vai tentar de novo; confira os avisos na tela.",
			};
		}
		return { status: "ok" };
	}
}
