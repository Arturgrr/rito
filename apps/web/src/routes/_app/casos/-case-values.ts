import type { ComboboxOption } from "@rito/ui/components/combobox";
import { z } from "zod";
import { clientName } from "../clientes/-client-values.ts";
import type { NoticeDetail } from "../publicacoes/-queries.ts";
import type { CaseBody, CaseDetail } from "./-queries.ts";

const text = (max: number) =>
	z.string().trim().max(max, "Este texto passou do tamanho máximo.");

const option = z.object({
	value: z.string(),
	label: z.string(),
	description: z.string().optional(),
}) satisfies z.ZodType<ComboboxOption>;

/** Só o essencial de quem acabou de chegar. O resto do cadastro fica para a tela do cliente. */
const newClient = z.object({
	kind: z.enum(["person", "company"]),
	name: z.string(),
	document: text(20),
	phone: text(40),
});

export const caseSchema = z
	.object({
		/** Caso antigo sem cliente continua podendo ser editado. */
		needsClient: z.boolean(),
		/** Na edição vale sempre `existing`. */
		clientMode: z.enum(["existing", "new"]),
		clients: z.array(option).max(50),
		newClient,
		title: z
			.string()
			.trim()
			.min(2, "Dê um título ao caso.")
			.max(300, "Use no máximo 300 letras."),
		area: z
			.string()
			.nullable()
			.refine((value) => value !== null, "Escolha a área."),
		status: z.string().nullable(),
		opposingParty: text(300),
		description: text(20_000),
		urgencyNotes: text(2000),
		/** Do processo que entra junto, quando o caso nasce de uma publicação. */
		sealed: z.boolean(),
	})
	.superRefine((value, issues) => {
		if (value.clientMode === "existing") {
			if (value.needsClient && value.clients.length === 0) {
				issues.addIssue({
					code: "custom",
					path: ["clients"],
					message: "Escolha o cliente, ou marque “É cliente novo”.",
				});
			}
			return;
		}
		const name = clientName.safeParse(value.newClient.name);
		if (name.success) return;
		issues.addIssue({
			code: "custom",
			path: ["newClient", "name"],
			message: name.error.issues[0]?.message ?? "Digite o nome do cliente.",
		});
	});

export type CaseValues = z.input<typeof caseSchema>;

export function caseValues(input: {
	current?: CaseDetail;
	client?: ComboboxOption;
	notice?: Pick<NoticeDetail, "secret">;
}): CaseValues {
	const { current, client, notice } = input;
	return {
		needsClient: !current,
		clientMode: "existing",
		clients:
			current?.clients.map(({ id, name }) => ({
				value: id,
				label: name ?? "Nome indisponível agora",
			})) ?? (client ? [client] : []),
		newClient: { kind: "person", name: "", document: "", phone: "" },
		title: current?.title ?? "",
		area: current?.area ?? null,
		status: current?.status ?? (notice ? "active" : "prospect"),
		opposingParty: current?.opposingParty ?? "",
		description: current?.description ?? "",
		urgencyNotes: current?.urgencyNotes ?? "",
		sealed: notice?.secret ?? false,
	};
}

const enums = z.object({
	area: z.enum([
		"civil",
		"family",
		"succession",
		"consumer",
		"labor",
		"social_security",
		"criminal",
		"tax",
		"business",
		"administrative",
		"real_estate",
		"other",
	]),
	/** Encerrar e reabrir têm botão próprio; a API recusa trocar por aqui. */
	status: z
		.enum(["prospect", "active", "suspended"])
		.optional()
		.catch(undefined),
});

export function caseBody(
	values: CaseValues,
	clientIds: string[],
): CaseBody & { clientIds: string[] } {
	const { area, status } = enums.parse(values);
	return {
		title: values.title,
		area,
		...(status ? { status } : {}),
		clientIds,
		opposingParty: values.opposingParty,
		description: values.description,
		urgencyNotes: values.urgencyNotes,
	};
}
