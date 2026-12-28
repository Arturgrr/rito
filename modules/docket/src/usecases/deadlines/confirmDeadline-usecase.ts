import { deadlineConfirmed } from "@rito/contracts";
import {
	assertHuman,
	type CivilDate,
	type RequestContext,
} from "@rito/module-kit";
import { type ChangeDeadlineDeps, changeDeadline } from "./change-deadline.ts";
import { eventOf, publishChange } from "./deadline-changes.ts";
import type { DeadlineView } from "./deadline-views.ts";
import { formatDate } from "./text.ts";

/** A pessoa envia a data que está confirmando; se for outra, a troca fica no histórico. */
export class ConfirmDeadlineUseCase {
	readonly #deps: ChangeDeadlineDeps;

	constructor(deps: ChangeDeadlineDeps) {
		this.#deps = deps;
	}

	async execute(
		ctx: RequestContext,
		id: string,
		data: { version: number; dueOn: CivilDate },
	): Promise<DeadlineView> {
		assertHuman(ctx, "deadline.confirm");
		const { userId } = ctx.actor;
		return changeDeadline(this.#deps, ctx, id, {
			version: data.version,
			from: ["proposed"],
			action: "confirmed",
			set: (current) => ({
				status: "open",
				dueOn: data.dueOn,
				dateSettled: current.dateSettled || data.dueOn !== current.dueOn,
				confirmedAt: new Date(),
				confirmedByUserId: userId,
			}),
			summary: (row) => `Prazo confirmado para ${formatDate(row.dueOn)}`,
			async after(row, uow, before) {
				await uow.publish(deadlineConfirmed, eventOf(row));
				// Quem guardou a data proposta precisa trocar.
				if (row.dueOn !== before.dueOn) await publishChange(uow, before, row);
			},
		});
	}
}
