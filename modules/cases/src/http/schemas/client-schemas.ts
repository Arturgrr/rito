import { clientKind } from "@rito/contracts";
import { idParams } from "@rito/module-kit";
import { z } from "zod";

/** Campo de texto que a tela pode mandar vazio: vazio e `null` são a mesma coisa. */
const optionalText = (max: number) =>
	z
		.string()
		.trim()
		.max(max)
		.transform((value) => value || null)
		.nullish();
const optionalEmail = z
	.union([z.email().max(200), z.literal("").transform(() => null)])
	.nullish();

export const clientFields = z.object({
	kind: clientKind,
	name: z.string().trim().min(2).max(200),
	document: optionalText(20).describe("CPF ou CNPJ, com ou sem pontuação"),
	identityCard: optionalText(40),
	nationality: optionalText(60),
	maritalStatus: optionalText(60),
	occupation: optionalText(120),
	email: optionalEmail,
	phone: optionalText(40),
	address: optionalText(500),
	notes: optionalText(5000),
});

export const contactFields = z.object({
	name: z.string().trim().min(2).max(200),
	relationship: optionalText(100),
	phone: optionalText(40),
	email: optionalEmail,
	notes: optionalText(1000),
});

export const contactView = z.object({
	id: z.uuid(),
	name: z.string(),
	relationship: z.string().nullable(),
	phone: z.string().nullable(),
	email: z.string().nullable(),
	notes: z.string().nullable(),
});

export const clientListItem = z.object({
	id: z.uuid(),
	kind: clientKind,
	name: z.string(),
	maskedDocument: z.string().nullable(),
	archived: z.boolean(),
	email: z.string().nullable(),
	phone: z.string().nullable(),
});

export const clientDetail = z.object({
	id: z.uuid(),
	kind: clientKind,
	name: z.string(),
	document: z.string().nullable().describe("CPF ou CNPJ sem pontuação"),
	identityCard: z.string().nullable(),
	nationality: z.string().nullable(),
	maritalStatus: z.string().nullable(),
	occupation: z.string().nullable(),
	email: z.string().nullable(),
	phone: z.string().nullable(),
	address: z.string().nullable(),
	notes: z.string().nullable(),
	archivedAt: z.iso.datetime().nullable(),
	createdAt: z.iso.datetime(),
	updatedAt: z.iso.datetime(),
	contacts: z.array(contactView),
});

export const contactParams = idParams.extend({ contactId: z.uuid() });
