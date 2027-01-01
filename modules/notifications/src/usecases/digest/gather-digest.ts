import type {
	AgendaApi,
	CourtsApi,
	DeadlinesApi,
	IdentityApi,
	SystemApi,
} from "@rito/contracts";
import {
	addDays,
	type CivilDate,
	type Logger,
	type RequestContext,
} from "@rito/module-kit";
import { isUpcoming } from "../alerts/current-state.ts";
import { endOfDay } from "../text.ts";
import { type DigestData, MAX_NOTICES } from "./compose-digest.ts";

export interface DigestSources {
	identity: IdentityApi;
	deadlines: DeadlinesApi;
	agenda: AgendaApi;
	courts: CourtsApi;
	system: SystemApi;
}

export async function gatherDigest(
	deps: DigestSources,
	ctx: RequestContext,
	input: { on: CivilDate; now: Date; logger: Logger },
): Promise<Omit<DigestData, "movements" | "oldNotices">> {
	const { on, now, logger } = input;
	const orNull = async <T>(work: Promise<T>): Promise<T | null> => {
		try {
			return await work;
		} catch (error) {
			logger.error({ err: error }, "digest source failed");
			return null;
		}
	};
	const [deadlines, appointments, notices, sync, oabs, failed] =
		await Promise.all([
			orNull(deps.deadlines.listPending(ctx, { until: addDays(on, 7) })),
			orNull(
				deps.agenda.listBetween(ctx, {
					from: now.toISOString(),
					to: endOfDay(addDays(on, 1)).toISOString(),
				}),
			),
			orNull(deps.courts.listUnhandledNotices(ctx, MAX_NOTICES + 1)),
			orNull(deps.courts.syncStatus(ctx)),
			orNull(deps.identity.listOabRegistrations(ctx)),
			orNull(deps.system.listFailedTasks(ctx)),
		]);
	return {
		on,
		deadlines,
		appointments: appointments?.filter(isUpcoming) ?? null,
		notices,
		sync,
		hasOab: oabs && oabs.length > 0,
		failedTasks: failed?.length ?? null,
	};
}
