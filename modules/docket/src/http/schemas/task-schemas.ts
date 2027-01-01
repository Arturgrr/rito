import { civilDate, plausibleDate } from "@rito/module-kit";
import { z } from "zod";
import { actorKind, notes, title, version } from "./deadline-schemas.ts";

export const taskView = z.object({
	id: z.uuid(),
	title: z.string(),
	notes: z.string().nullable(),
	status: z.enum(["open", "done"]),
	dueOn: civilDate.nullable(),
	overdue: z.boolean(),
	caseId: z.uuid().nullable(),
	caseTitle: z.string().nullable(),
	deadlineId: z.uuid().nullable(),
	createdByKind: actorKind,
	createdByUserId: z.uuid().nullable(),
	completedAt: z.iso.datetime({ offset: true }).nullable(),
	version: z.number().int(),
	createdAt: z.iso.datetime({ offset: true }),
});
export const newTask = z.object({
	title,
	notes: notes.default(null),
	dueOn: plausibleDate.nullable().default(null),
	caseId: z.uuid().nullable().default(null),
	deadlineId: z.uuid().nullable().default(null),
});
export const taskEdit = z.object({
	version,
	title: title.optional(),
	notes: notes.optional(),
	dueOn: plausibleDate.nullable().optional(),
	caseId: z.uuid().nullable().optional(),
	deadlineId: z.uuid().nullable().optional(),
});
