import { AppError, type CivilDate } from "@rito/module-kit";
import { z } from "zod";
import {
	feeKinds,
	type NewAgreement,
} from "../../repositories/agreement-repository.ts";
import type { NewInstallment } from "../../repositories/installment-repository.ts";
import { formatBasisPoints, formatCents, splitCents } from "../money.ts";
import { addMonths, assertPlausible } from "../months.ts";

export const feeKind = z.enum(feeKinds);

export type FeeTerms =
	| { kind: "fixed"; amountCents: number; dueOn: CivilDate }
	| {
			kind: "installments";
			/** Total do contrato, não de cada parcela. */
			amountCents: number;
			count: number;
			firstDueOn: CivilDate;
	  }
	| { kind: "success_fee"; successFeeBps: number }
	| {
			kind: "monthly";
			/** Valor de cada mês. */
			amountCents: number;
			firstDueOn: CivilDate;
			endsOn: CivilDate | null;
	  };

export type InstallmentPlan = Pick<
	NewInstallment,
	"number" | "label" | "amountCents" | "dueOn"
>;

/** Colunas do contrato e parcelas que já nascem com ele. As do mensal são geradas à parte. */
export function planTerms(
	terms: FeeTerms,
	today: CivilDate,
): {
	columns: Pick<
		NewAgreement,
		"amountCents" | "firstDueOn" | "endsOn" | "successFeeBps"
	>;
	parts: InstallmentPlan[];
} {
	switch (terms.kind) {
		case "fixed": {
			const { amountCents, dueOn } = terms;
			assertPlausible(dueOn, today);
			return {
				columns: { amountCents, firstDueOn: dueOn },
				parts: [{ number: 1, label: null, amountCents, dueOn }],
			};
		}
		case "installments": {
			const { amountCents, count: size, firstDueOn } = terms;
			assertPlausible(firstDueOn, today);
			if (amountCents < size) {
				throw new AppError(
					"invalid_input",
					"O total é pequeno demais para tantas parcelas.",
				);
			}
			return {
				columns: { amountCents, firstDueOn },
				parts: splitCents(amountCents, size).map((part, index) => ({
					number: index + 1,
					label: `${index + 1}/${size}`,
					amountCents: part,
					dueOn: addMonths(firstDueOn, index),
				})),
			};
		}
		case "monthly": {
			const { amountCents, firstDueOn, endsOn } = terms;
			assertPlausible(firstDueOn, today);
			if (endsOn && endsOn < firstDueOn) {
				throw new AppError(
					"invalid_input",
					"O fim precisa ser depois do primeiro vencimento.",
				);
			}
			return { columns: { amountCents, firstDueOn, endsOn }, parts: [] };
		}
		case "success_fee":
			return { columns: { successFeeBps: terms.successFeeBps }, parts: [] };
	}
}

export function describeTerms(terms: FeeTerms): string {
	switch (terms.kind) {
		case "fixed":
			return `valor fixo de ${formatCents(terms.amountCents)}`;
		case "installments":
			return `${formatCents(terms.amountCents)} em ${terms.count} parcelas`;
		case "monthly":
			return `${formatCents(terms.amountCents)} por mês`;
		case "success_fee":
			return `${formatBasisPoints(terms.successFeeBps)} de êxito`;
	}
}
