import { createHash } from "node:crypto";
import type { IdentityApi, SystemApi } from "@rito/contracts";
import type { ModuleDb } from "@rito/db";
import { type RequestContext, today } from "@rito/module-kit";
import { and, eq, ne } from "drizzle-orm";
import { notifications } from "../database/schema/index.ts";
import {
	aboutSubject,
	type OutsideChannels,
	raiseAlerts,
	settleAlerts,
} from "./alerts.ts";
import { paths } from "./links.ts";
import { failedTasksText } from "./messages.ts";

const SUBJECT = { type: "system", id: "failed_tasks" } as const;

/** Avisa quem administra o escritório uma vez por dia, e de novo se outro tipo de tarefa falhar. */
export function createFailedTaskCheck(input: {
	db: ModuleDb;
	deps: { identity: IdentityApi; system: SystemApi };
	available: OutsideChannels;
	requestDelivery: (ctx: RequestContext) => Promise<void>;
	now: () => Date;
}) {
	const { db, deps, available, requestDelivery, now } = input;

	return async (ctx: RequestContext): Promise<void> => {
		const failed = await deps.system.listFailedTasks(ctx);
		if (failed.length === 0) {
			await db.run(ctx, ({ tx }) => settleAlerts(tx, aboutSubject(SUBJECT)));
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
		const managers = (await deps.identity.listMembers(ctx)).filter(
			({ role }) => role !== "member",
		);
		const queued = await db.run(ctx, async (uow) => {
			const about = aboutSubject(SUBJECT);
			await settleAlerts(
				uow.tx,
				and(about, ne(notifications.dedupeKey, dedupeKey)),
			);
			// Só a quantidade mudou.
			await uow.tx
				.update(notifications)
				.set(texts)
				.where(and(about, eq(notifications.dedupeKey, dedupeKey)));
			return raiseAlerts(
				uow,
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
		if (queued) await requestDelivery(ctx);
	};
}
