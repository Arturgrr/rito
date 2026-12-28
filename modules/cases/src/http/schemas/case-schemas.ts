import { caseArea, caseStatus, movementSource } from "@rito/contracts";
import { z } from "zod";
import { optionalText } from "./text-schemas.ts";

export const caseFields = z.object({
	title: z.string().trim().min(2).max(300),
	area: caseArea,
	status: caseStatus
		.exclude(["closed"])
		.optional()
		.describe("Sem informar, o caso começa como `prospect`"),
	clientIds: z.array(z.uuid()).max(50).optional(),
	opposingParty: optionalText(300),
	description: optionalText(20_000),
	urgencyNotes: optionalText(2000),
});

const instance = z.enum(["first", "second", "superior"]);

export const proceedingFields = z.object({
	instance: instance.nullish(),
	proceedingClass: optionalText(200),
	courtUnit: optionalText(200),
	sealed: z.boolean().optional().describe("Segredo de justiça"),
});

const proceedingView = z.object({
	id: z.uuid(),
	caseId: z.uuid(),
	cnjNumber: z.string().describe("20 dígitos, sem pontuação"),
	courtCode: z.string(),
	sealed: z.boolean(),
	monitored: z.boolean(),
});

export const proceedingDetail = proceedingView.extend({
	instance: instance.nullable(),
	proceedingClass: z.string().nullable(),
	courtUnit: z.string().nullable(),
	createdAt: z.iso.datetime(),
});

export const caseListItem = z.object({
	id: z.uuid(),
	title: z.string(),
	area: caseArea,
	status: caseStatus,
	clientIds: z.array(z.uuid()),
	clients: z.array(
		z.object({
			id: z.uuid(),
			name: z
				.string()
				.nullable()
				.describe("Vazio se o cadastro de clientes estiver fora do ar"),
		}),
	),
	proceedings: z.array(proceedingView),
	opposingParty: z.string().nullable(),
	urgencyNotes: z.string().nullable(),
	visibleToAgents: z.boolean().describe("Agentes de IA enxergam este caso"),
	updatedAt: z.iso.datetime(),
});

export const caseDetail = caseListItem.extend({
	proceedings: z.array(proceedingDetail),
	description: z.string().nullable(),
	agentAccess: z.enum(["default", "released", "blocked"]),
	closedAt: z.iso.datetime().nullable(),
	createdAt: z.iso.datetime(),
});

export const noteView = z.object({
	id: z.uuid(),
	occurredAt: z.iso.datetime(),
	body: z.string(),
	writtenByAi: z.boolean(),
	authorUserId: z
		.uuid()
		.describe("Quem escreveu ou, se foi uma IA, a pessoa que a conectou"),
});

export const movementView = z.object({
	id: z.uuid(),
	proceedingId: z.uuid(),
	source: movementSource,
	occurredAt: z.iso.datetime(),
	code: z.number().int().nullable(),
	title: z.string(),
	detail: z.string().nullable(),
});
