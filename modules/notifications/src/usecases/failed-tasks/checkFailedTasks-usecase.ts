import { createHash } from "node:crypto";
import type { SystemApi } from "@rito/contracts";
import { type RequestContext, today } from "@rito/module-kit";
import { NotificationRepository } from "../../repositories/notification-repository.ts";
import { raiseAlerts } from "../alerts/raise-alerts.ts";
import type { AlertDeps } from "../alerts/react-to-event.ts";
import { paths } from "../links.ts";
import { failedTasksText } from "./failed-tasks-text.ts";

const SUBJECT = { type: "system", id: "failed_tasks" } as const;

/** Avisa quem administra o escritório uma vez por dia, e de novo se outro tipo de tarefa falhar. */
export class CheckFailedTasksUseCase {
	readonly #deps: AlertDeps & { system: SystemApi };

	constructor(deps: AlertDeps & { system: SystemApi }) {
		this.#deps = deps;
	}

	async execute(ctx: RequestContext): Promise<void> {
		const { db, identity, system, available, requestDelivery, now } =
			this.#deps;
		const failed = await system.listFailedTasks(ctx);
		if (failed.length === 0) {
			await db.run(ctx, ({ tx }) =>
				new NotificationRepository(tx).settleAbout(SUBJECT),
			);
			return;
		}
		const kinds = [
			...new Set(failed.map((item) => `${item.module}.${item.task}`)),
		]
			.sort()
			.join();
		const hash = createHash("sha256").update(kinds).digest("hex").slice(0, 16);
		const dedupeKey = `system:failed_tasks:${today(now())}:${hash}`;
		const { title, consequence } = failedTasksText(failed.length);
		const texts = { title, outsideText: `${title}. ${consequence}` };
		const managers = (await identity.listMembers(ctx)).filter(
			({ role }) => role !== "member",
		);
		const queued = await db.run(ctx, async ({ tx }) => {
			const notifications = new NotificationRepository(tx);
			await notifications.settleAbout(SUBJECT, { exceptKey: dedupeKey });
			// Só a quantidade mudou.
			await notifications.updateTexts(SUBJECT, texts, { key: dedupeKey });
			return raiseAlerts(
				tx,
				ctx,
				managers,
				[
					{
						category: "system",
						dedupeKey,
						...texts,
						body: `${consequence} Confira prazos e publicações no site do tribunal e peça a quem cuida do servidor para verificar o Rito.`,
						path: paths.settings,
						subject: SUBJECT,
					},
				],
				{ available, now: now() },
			);
		});
		if (queued) await requestDelivery.execute(ctx);
	}
}
