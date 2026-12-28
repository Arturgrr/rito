import type { CasesApi } from "@rito/contracts";
import type { ModuleDb } from "@rito/db";
import type { RequestContext } from "@rito/module-kit";
import {
	type AppointmentFilter,
	AppointmentRepository,
	type AppointmentVisibility,
} from "../../repositories/appointment-repository.ts";

/**
 * O agente só vê compromisso sem caso ou de caso que o módulo `cases` mostra a ele. Vira filtro
 * na consulta, para a contagem e a paginação também não revelarem o que foi escondido.
 */
export async function visibilityFor(
	deps: { db: ModuleDb; cases: CasesApi },
	ctx: RequestContext,
	filter: AppointmentFilter,
): Promise<AppointmentVisibility> {
	if (ctx.actor.kind !== "agent") return "all";
	const ids = await deps.db.run(ctx, ({ tx }) =>
		new AppointmentRepository(tx).listCaseIds(filter),
	);
	const visible = ids.length > 0 ? await deps.cases.getByIds(ctx, ids) : [];
	return { onlyCaseIds: visible.map(({ id }) => id) };
}
