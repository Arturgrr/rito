import type { ComboboxOption } from "@rito/ui/components/combobox";
import { z } from "zod";
import { centsOf, moneyText, parsePercent, toCents } from "../-money.ts";
import type { Agreement } from "../-queries.ts";

export const MAX_INSTALLMENTS = 120;

export interface AgreementValues {
	client: ComboboxOption | null;
	legalCase: ComboboxOption | null;
	description: string;
	notes: string;
	kind: Agreement["kind"];
	amount: string;
	count: string;
	percent: string;
	firstDueOn: string;
	endsOn: string;
}

export interface CaseParties {
	id: string;
	title: string;
	clients: readonly { id: string; name: string | null }[];
}

/** Contrato pedido na tela de um caso. Com mais de um cliente, quem paga é a pessoa que escolhe. */
export function forCase({ id, title, clients }: CaseParties) {
	const legalCase = { value: id, label: title };
	const [only, ...others] = clients;
	const client =
		only && others.length === 0
			? { value: only.id, label: only.name ?? "Nome indisponível agora" }
			: null;
	return {
		values: { client, legalCase },
		clientHint:
			others.length > 0
				? `O caso “${title}” tem mais de um cliente. Escolha quem vai pagar.`
				: undefined,
		/** Trocar o cliente solta o caso, a não ser que ele também seja parte. */
		caseOf: (chosen: ComboboxOption | null) =>
			clients.some((party) => party.id === chosen?.value) ? legalCase : null,
	};
}

export function parseCount(text: string): number | null {
	const count = /^\d{1,3}$/.test(text.trim()) ? Number(text) : 0;
	return count >= 2 && count <= MAX_INSTALLMENTS ? count : null;
}

const description = z
	.string()
	.trim()
	.min(2, "Diga do que são os honorários.")
	.max(200, "Escreva no máximo 200 letras.");

/**
 * Só confere os campos do tipo escolhido: os outros ficam escondidos e o erro deles não apareceria.
 * Tudo no `superRefine`, que o Zod pula se um campo já falhou antes: os erros viriam em duas levas.
 */
export const agreementValues = z
	.object({
		client: z.custom<ComboboxOption | null>(),
		legalCase: z.custom<ComboboxOption | null>(),
		description: z.string(),
		notes: z.string(),
		kind: z.enum(["fixed", "installments", "monthly", "success_fee"]),
		amount: z.string(),
		count: z.string(),
		percent: z.string(),
		firstDueOn: z.string(),
		endsOn: z.string(),
	})
	.superRefine((value, context) => {
		const fail = (path: keyof AgreementValues, message: string) =>
			context.addIssue({ code: "custom", path: [path], message });
		if (!value.client) fail("client", "Escolha o cliente.");
		const described = description.safeParse(value.description);
		if (!described.success) {
			fail(
				"description",
				described.error.issues[0]?.message ?? "Confira a descrição.",
			);
		}
		if (value.notes.length > 2000) {
			fail("notes", "Escreva no máximo 2.000 letras.");
		}
		if (value.kind === "success_fee") {
			if (parsePercent(value.percent) === null) {
				fail("percent", "Escreva um percentual até 100, como 30 ou 12,5.");
			}
			return;
		}
		const amount = moneyText.safeParse(value.amount);
		if (!amount.success) {
			fail("amount", amount.error.issues[0]?.message ?? "Confira o valor.");
		}
		if (!z.iso.date().safeParse(value.firstDueOn).success) {
			fail("firstDueOn", "Informe a data do vencimento.");
		}
		if (value.kind === "installments") {
			const count = parseCount(value.count);
			if (count === null) {
				fail("count", `Escreva um número de 2 a ${MAX_INSTALLMENTS}.`);
			} else if ((toCents(value.amount) ?? count) < count) {
				fail("amount", "O total é pequeno demais para tantas parcelas.");
			}
		}
		if (
			value.kind === "monthly" &&
			value.endsOn &&
			value.endsOn < value.firstDueOn
		) {
			fail("endsOn", "O fim precisa ser depois do primeiro vencimento.");
		}
	});

/** O corpo `terms` da API, a partir de valores já conferidos por `agreementValues`. */
export function termsOf(value: AgreementValues) {
	const { kind, firstDueOn } = value;
	switch (kind) {
		case "fixed":
			return { kind, amountCents: centsOf(value.amount), dueOn: firstDueOn };
		case "installments": {
			const count = parseCount(value.count);
			if (count === null) throw new Error("count was not validated");
			return { kind, amountCents: centsOf(value.amount), count, firstDueOn };
		}
		case "monthly":
			return {
				kind,
				amountCents: centsOf(value.amount),
				firstDueOn,
				endsOn: value.endsOn || null,
			};
		case "success_fee": {
			const successFeeBps = parsePercent(value.percent);
			if (successFeeBps === null) throw new Error("percent was not validated");
			return { kind, successFeeBps };
		}
	}
}
