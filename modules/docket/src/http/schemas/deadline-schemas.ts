import { countingRule, courtCode, deadlineStatus } from "@rito/contracts";
import { civilDate, plausibleDate } from "@rito/module-kit";
import { z } from "zod";
import {
	type Computation,
	calculationInput,
} from "../../usecases/deadlines/deadline-calculation.ts";
import { dateBasis } from "../../usecases/deadlines/deadline-views.ts";

export const actorKind = z.enum(["user", "agent", "system"]);

const alternative = z
	.object({
		dueOn: civilDate,
		counting: countingRule,
		recess: z.enum(["suspends", "runs"]),
	})
	.nullable()
	.describe(
		"A outra data possível, quando a regra depende do caso. Nulo se não há dúvida.",
	);

export const computation = z.object({
	publishedOn: civilDate,
	startsOn: civilDate,
	dueOn: civilDate,
	skipped: z.array(z.object({ date: civilDate, reason: z.string() })),
	warnings: z.array(z.string()),
	officialCalendar: z.boolean(),
	alternative,
}) satisfies z.ZodType<Computation>;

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
	earliestOn: civilDate.describe(
		"A mais cedo das datas possíveis enquanto ninguém confirma; depois, igual a `dueOn`. Ordena, filtra e agrupa.",
	),
	needsReading: z
		.boolean()
		.describe(
			"Publicação sem prazo claro, com data provisória, que ninguém leu ainda.",
		),
	computedDueOn: civilDate.nullable(),
	overdue: z.boolean(),
	warnings: z.array(z.string()),
	/**
	 * `calculated`: conta de dias. `hours`: prazo em horas. `provisional`: primeiro dia útil, sem prazo
	 * claro. `notice`: data escrita na publicação. `typed`: digitada por alguém.
	 */
	basis: z.enum(dateBasis),
	officialCalendar: z.boolean().nullable(),
	alternative,
	excerpt: z.string().nullable(),
	caseId: z.uuid().nullable(),
	caseTitle: z.string().nullable(),
	noticeId: z.uuid().nullable(),
	cnjNumber: z
		.string()
		.nullable()
		.describe(
			"Processo da publicação ou, em prazo criado à mão, o único processo do caso.",
		),
	courtCode: courtCode.nullable(),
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
			/** `same_notice`: outro prazo da mesma publicação. `republication`: da original ou da repetida. */
			relation: z.enum(["same_notice", "republication"]),
			id: z.uuid(),
			title: z.string(),
			status: deadlineStatus,
			dueOn: civilDate,
			earliestOn: civilDate,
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
	/** Publicações para ler, da mais nova para a mais antiga. Não aparecem nas outras partes. */
	readings: section,
});

export const title = z.string().trim().min(2).max(300);
export const notes = z.string().trim().max(5000).nullable();
export const reason = z.string().trim().min(2).max(1000);
export const version = z.number().int().min(1);

export const newDeadline = z.object({
	title,
	notes: notes.default(null),
	caseId: z.uuid().nullable().default(null),
	noticeId: z
		.uuid()
		.nullable()
		.default(null)
		.describe("Publicação que deu origem ao prazo."),
	dueOn: plausibleDate.optional().describe("Sem ela, vale a data calculada."),
	calculation: calculationInput.optional(),
});

export const deadlineEdit = z.object({
	version,
	title: title.optional(),
	notes: notes.optional(),
	caseId: z.uuid().nullable().optional(),
	dueOn: plausibleDate.optional(),
	calculation: calculationInput.optional(),
	countingConfirmed: z
		.boolean()
		.optional()
		.describe(
			"Verdadeiro só se a pessoa conferiu se os dias são úteis ou corridos. Sem isto, a dúvida da conta anterior continua, com a data mais cedo e o aviso. Vale junto com `calculation`.",
		),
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
