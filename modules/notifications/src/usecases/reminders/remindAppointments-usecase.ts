import type { AgendaApi } from "@rito/contracts";
import type { RequestContext } from "@rito/module-kit";
import { NotificationRepository } from "../../repositories/notification-repository.ts";
import {
	appointmentReminder,
	appointmentStage,
} from "../alerts/appointment-texts.ts";
import { appointmentsAround, isUpcoming } from "../alerts/current-state.ts";
import type { AlertDeps } from "../alerts/react-to-event.ts";
import { raiseReminders } from "./raise-reminders.ts";

export class RemindAppointmentsUseCase {
	readonly #deps: AlertDeps & { agenda: AgendaApi };

	constructor(deps: AlertDeps & { agenda: AgendaApi }) {
		this.#deps = deps;
	}

	async execute(ctx: RequestContext): Promise<void> {
		await this.#settleDecidedProposals(ctx);
		const at = this.#deps.now();
		const upcoming = await this.#deps.agenda.listBetween(ctx, {
			from: at.toISOString(),
			to: new Date(at.getTime() + 25 * 3_600_000).toISOString(),
		});
		await raiseReminders(
			this.#deps,
			ctx,
			upcoming.filter(isUpcoming).flatMap((item) => {
				const stage = appointmentStage(item, at);
				return stage ? [appointmentReminder(item, stage)] : [];
			}),
		);
	}

	/** Descartar a proposta de um agente não gera evento. */
	async #settleDecidedProposals(ctx: RequestContext): Promise<void> {
		const { db, agenda } = this.#deps;
		const shown = await db.run(ctx, ({ tx }) =>
			new NotificationRepository(tx).listProposedAppointments(),
		);
		if (shown.length === 0) return;
		const appointments = await appointmentsAround(
			agenda,
			ctx,
			shown.flatMap(({ startsAt }) => startsAt ?? []),
		);
		const waiting = new Set(
			appointments
				.filter(({ status }) => status === "proposed")
				.map(({ id }) => id),
		);
		const decided = shown.filter((item) => !waiting.has(item.appointmentId));
		if (decided.length === 0) return;
		await db.run(ctx, ({ tx }) =>
			new NotificationRepository(tx).settle(decided.map(({ id }) => id)),
		);
	}
}
