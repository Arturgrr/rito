import {
	countingRule,
	courtCode,
	type DeadlineComputation,
	deadlineStatus,
} from "@rito/contracts";
import { civilDate } from "@rito/module-kit";
import { z } from "zod";
import { calculationInput } from "../core/calculate.ts";

const actorKind = z.enum(["user", "agent", "system"]);

export const computation = z.object({
	publishedOn: civilDate,
	startsOn: civilDate,
	dueOn: civilDate,
	skipped: z.array(z.object({ date: civilDate, reason: z.string() })),
	warnings: z.array(z.string()),
	officialCalendar: z.boolean(),
}) satisfies z.ZodType<DeadlineComputation>;

const storedCalculation = z.object({
	input: z.object({
		courtCode,
		availableOn: civilDate.nullable(),
		publishedOn: civilDate.nullable(),
		days: z.number().int(),
		counting: countingRule,
		doubled: z.boolean(),
		recess: z.enum(["suspends", "runs"]).nullable(),
		locality: z.string().nullable(),
	}),
	result: computation,
});

export const deadlineView = z.object({
	id: z.uuid(),
	title: z.string(),
	notes: z.string().nullable(),
	status: deadlineStatus,
	dueOn: civilDate,
	computedDueOn: civilDate.nullable(),
	overdue: z.boolean(),
	warnings: z.array(z.string()),
	officialCalendar: z.boolean().nullable(),
	excerpt: z.string().nullable(),
	caseId: z.uuid().nullable(),
	caseTitle: z.string().nullable(),
	noticeId: z.uuid().nullable(),
	createdByKind: actorKind,
	createdByUserId: z.uuid().nullable(),
	confirmedAt: z.iso.datetime({ offset: true }).nullable(),
	closedAt: z.iso.datetime({ offset: true }).nullable(),
	closingNote: z.string().nullable(),
	version: z.number().int(),
	createdAt: z.iso.datetime({ offset: true }),
});

export const deadlineDetail = deadlineView.extend({
	calculation: storedCalculation.nullable(),
	related: z.array(
		z.object({
			id: z.uuid(),
			title: z.string(),
			status: deadlineStatus,
			dueOn: civilDate,
		}),
	),
	history: z.array(
		z.object({
			action: z.string(),
			actorKind,
			actorUserId: z.uuid().nullable(),
			changes: z.record(
				z.string(),
				z.object({ from: z.string().nullable(), to: z.string().nullable() }),
			),
			reason: z.string().nullable(),
			occurredAt: z.iso.datetime({ offset: true }),
		}),
	),
});

const section = z.object({
	total: z.number().int(),
	items: z.array(deadlineView),
});
export const board = z.object({
	today: civilDate,
	overdue: section,
	dueToday: section,
	nextSevenDays: section,
	toConfirm: section,
});

export const title = z.string().trim().min(2).max(300);
export const notes = z.string().trim().max(5000).nullable();
export const reason = z.string().trim().min(2).max(1000);
export const version = z.number().int().min(1);

export const newDeadline = z.object({
	title,
	notes: notes.default(null),
	caseId: z.uuid().nullable().default(null),
	dueOn: civilDate.optional().describe("Sem ela, vale a data calculada."),
	calculation: calculationInput.optional(),
});

export const deadlineEdit = z.object({
	version,
	title: title.optional(),
	notes: notes.optional(),
	caseId: z.uuid().nullable().optional(),
	dueOn: civilDate.optional(),
	calculation: calculationInput.optional(),
	reason: reason.optional(),
});

/** Aceita `?status=open&status=proposed` e `?status=open,proposed`. */
export const statusList = z
	.preprocess(
		(value) =>
			typeof value === "string" ? value.split(",").filter(Boolean) : value,
		z.array(deadlineStatus).max(4),
	)
	.optional();
/** Texto de URL: "false" não pode virar verdadeiro. */
export const flag = z
	.enum(["true", "false"])
	.transform((value) => value === "true")
	.optional();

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
	dueOn: civilDate.nullable().default(null),
	caseId: z.uuid().nullable().default(null),
	deadlineId: z.uuid().nullable().default(null),
});
export const taskEdit = z.object({
	version,
	title: title.optional(),
	notes: notes.optional(),
	dueOn: civilDate.nullable().optional(),
	caseId: z.uuid().nullable().optional(),
	deadlineId: z.uuid().nullable().optional(),
});

export const coverage = z.object({
	courtCode,
	year: z.number().int(),
	coverage: z.enum(["official", "partial", "missing"]),
	capturedOn: civilDate.nullable(),
	note: z.string().nullable(),
	sources: z.array(z.object({ title: z.string(), url: z.string() })),
	days: z.array(
		z.object({
			date: civilDate,
			kind: z.enum(["closed", "recess", "suspended", "optional", "local"]),
			name: z.string(),
		}),
	),
});

export const closureView = z.object({
	id: z.uuid(),
	courtCode,
	locality: z.string().nullable(),
	startsOn: civilDate,
	endsOn: civilDate,
	kind: z.enum(["closed", "suspended"]),
	reason: z.string(),
	source: z.string().nullable(),
	createdByUserId: z.uuid(),
});
export const newClosure = z.object({
	courtCode,
	locality: z
		.string()
		.trim()
		.min(2)
		.max(100)
		.nullable()
		.default(null)
		.describe("Cidade da comarca. Sem ela, vale para o tribunal todo."),
	startsOn: civilDate,
	endsOn: civilDate,
	kind: z
		.enum(["closed", "suspended"])
		.describe("`closed`: sem expediente. `suspended`: só os prazos param."),
	reason: z.string().trim().min(3).max(200),
	source: z.string().trim().max(500).nullable().default(null),
});
