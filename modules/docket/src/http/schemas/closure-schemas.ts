import { courtCode } from "@rito/contracts";
import { civilDate, plausibleDate } from "@rito/module-kit";
import { z } from "zod";

export const calendarCoverage = z.object({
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
	startsOn: plausibleDate,
	endsOn: plausibleDate,
	kind: z
		.enum(["closed", "suspended"])
		.describe("`closed`: sem expediente. `suspended`: só os prazos param."),
	reason: z.string().trim().min(3).max(200),
	source: z.string().trim().max(500).nullable().default(null),
});
