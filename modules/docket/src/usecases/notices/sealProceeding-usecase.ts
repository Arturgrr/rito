import type { CasesApi } from "@rito/contracts";
import { type RequestContext, systemContext } from "@rito/module-kit";

/**
 * Leva ao módulo de casos o segredo de justiça que o tribunal indicou, para o caso sumir dos agentes. Processo
 * que já está fechado não é fechado de novo: isso cancelaria a liberação que uma pessoa deu sabendo do segredo.
 */
export class SealProceedingUseCase {
	readonly #cases: CasesApi;

	constructor(deps: { cases: CasesApi }) {
		this.#cases = deps.cases;
	}

	async execute(
		ctx: RequestContext,
		proceeding: { id: string; sealed: boolean },
	): Promise<void> {
		if (proceeding.sealed) return;
		await this.#cases.markProceedingSealed(
			systemContext(ctx.tenantId, "courts.secrecy"),
			proceeding.id,
		);
	}
}
