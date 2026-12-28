import { z } from "zod";
import { maskCnpj, maskCpf } from "@/lib/masks.ts";
import type { Client, ClientKind } from "./-queries.ts";

export const KIND_OPTIONS = [
	{ value: "person", label: "Pessoa" },
	{ value: "company", label: "Empresa" },
] as const;

/** O que muda no cadastro conforme o tipo do cliente. */
export const BY_KIND = {
	person: { name: "Nome completo", document: "CPF", mask: maskCpf },
	company: { name: "Razão social", document: "CNPJ", mask: maskCnpj },
} as const satisfies Record<
	ClientKind,
	{ name: string; document: string; mask: (text: string) => string }
>;

const text = (max: number) =>
	z.string().trim().max(max, `Use no máximo ${max} letras.`);
export const optionalEmail = z.union([
	z.literal(""),
	z.string().trim().pipe(z.email("Confira o e-mail digitado.")),
]);

export const clientName = z
	.string()
	.trim()
	.min(2, "Digite o nome do cliente.")
	.max(200, "Use no máximo 200 letras.");

export const clientSchema = z.object({
	kind: z.enum(["person", "company"]),
	name: clientName,
	document: text(20),
	identityCard: text(40),
	nationality: text(60),
	maritalStatus: text(60),
	occupation: text(120),
	email: optionalEmail,
	phone: text(40),
	address: text(500),
	notes: text(5000),
});
export type ClientValues = z.output<typeof clientSchema>;

export function clientValues(client?: Client): ClientValues {
	const kind = client?.kind ?? "person";
	return {
		kind,
		name: client?.name ?? "",
		document: BY_KIND[kind].mask(client?.document ?? ""),
		identityCard: client?.identityCard ?? "",
		nationality: client?.nationality ?? "",
		maritalStatus: client?.maritalStatus ?? "",
		occupation: client?.occupation ?? "",
		email: client?.email ?? "",
		phone: client?.phone ?? "",
		address: client?.address ?? "",
		notes: client?.notes ?? "",
	};
}

/** Empresa não tem RG nem estado civil: o que sobrou de quando era "pessoa" não pode ir junto, escondido. */
export function clientBody(values: ClientValues): ClientValues {
	if (values.kind === "person") return values;
	return {
		...values,
		identityCard: "",
		nationality: "",
		maritalStatus: "",
		occupation: "",
	};
}
