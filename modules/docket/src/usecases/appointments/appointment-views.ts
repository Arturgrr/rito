import type { CasesApi } from "@rito/contracts";
import type { Logger, RequestContext } from "@rito/module-kit";
import type {
	AppointmentChangeRecord,
	AppointmentRecord,
} from "../../repositories/appointment-repository.ts";
import { textFor, textsFor } from "./appointment-texts.ts";
import { officeDate, officeIso } from "./office-time.ts";

/** O nome do caso é só enfeite: se `cases` falhar, a agenda continua abrindo. */
export async function toAppointmentViews(
	{ cases, logger }: { cases: CasesApi; logger: Logger },
	ctx: RequestContext,
	rows: readonly AppointmentRecord[],
) {
	const ids = [...new Set(rows.flatMap(({ caseId }) => caseId ?? []))];
	const titles = new Map<string, string>();
	if (ids.length > 0) {
		try {
			for (const found of await cases.getByIds(ctx, ids)) {
				titles.set(found.id, textFor(ctx, found.title));
			}
		} catch (error) {
			logger.warn({ err: error }, "agenda: case titles unavailable");
		}
	}
	return rows.map((row) => toView(textsFor(ctx, row), titles));
}

function toView(row: AppointmentRecord, titles: ReadonlyMap<string, string>) {
	return {
		id: row.id,
		title: row.title,
		kind: row.kind,
		status: row.status,
		allDay: row.allDay,
		startsAt: officeIso(row.startsAt),
		endsAt: officeIso(row.endsAt),
		startsOn: officeDate(row.startsAt),
		/** Último dia ocupado, incluído. */
		endsOn: officeDate(new Date(row.endsAt.getTime() - 1)),
		location: row.location,
		videoUrl: row.videoUrl,
		caseId: row.caseId,
		caseTitle: row.caseId ? (titles.get(row.caseId) ?? null) : null,
		notes: row.notes,
		proposedByAgent: row.proposedByClientId !== null,
		createdAt: officeIso(row.createdAt),
	};
}

export function toConflictView(ctx: RequestContext, row: AppointmentRecord) {
	return {
		id: row.id,
		title: textFor(ctx, row.title),
		kind: row.kind,
		status: row.status,
		startsAt: officeIso(row.startsAt),
		endsAt: officeIso(row.endsAt),
		allDay: row.allDay,
	};
}

export function toChangeView(change: AppointmentChangeRecord) {
	return {
		action: change.action,
		at: officeIso(change.createdAt),
		userId: change.userId,
		reason: change.reason,
		previousStartsAt: change.previousStartsAt
			? officeIso(change.previousStartsAt)
			: null,
		previousEndsAt: change.previousEndsAt
			? officeIso(change.previousEndsAt)
			: null,
	};
}
