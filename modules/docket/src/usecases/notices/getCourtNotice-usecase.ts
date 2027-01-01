import type { CasesApi } from "@rito/contracts";
import type { ModuleDb } from "@rito/db";
import {
	assertNotAgent,
	type Logger,
	type RequestContext,
} from "@rito/module-kit";
import { loadNotice } from "./load-notice.ts";
import { toNoticeDetail } from "./notice-views.ts";

/** Traz o teor sem mascarar: só para a tela. O agente usa `ReadNoticeForAgentUseCase`. */
export class GetCourtNoticeUseCase {
	readonly #deps: { db: ModuleDb; cases: CasesApi; logger: Logger };

	constructor(deps: { db: ModuleDb; cases: CasesApi; logger: Logger }) {
		this.#deps = deps;
	}

	async execute(ctx: RequestContext, id: string) {
		assertNotAgent(ctx, "notice.read");
		return toNoticeDetail(ctx, await loadNotice(this.#deps, ctx, id));
	}
}
