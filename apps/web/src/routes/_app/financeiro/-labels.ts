import { formatMoney } from "@/lib/format.ts";
import { formatPercent } from "./-money.ts";
import type { Agreement, AgreementInstallment } from "./-queries.ts";

export const KIND: Record<Agreement["kind"], string> = {
	fixed: "Valor fixo",
	installments: "Parcelado",
	monthly: "Mensal",
	success_fee: "Êxito",
};

/** `R$ 500,00 por mês`: o combinado em uma linha. */
export function describeTerms({
	kind,
	amountCents,
	successFeeBps,
}: Pick<Agreement, "kind" | "amountCents" | "successFeeBps">): string {
	const amount = formatMoney(amountCents ?? 0);
	switch (kind) {
		case "fixed":
			return `${amount}, de uma vez`;
		case "installments":
			return `${amount}, parcelado`;
		case "monthly":
			return `${amount} por mês`;
		case "success_fee":
			return `${formatPercent(successFeeBps ?? 0)} do que o cliente ganhar`;
	}
}

type Method = AgreementInstallment["payments"][number]["method"];

export const METHOD: Record<Method, string> = {
	pix: "Pix",
	transfer: "Transferência",
	boleto: "Boleto",
	card: "Cartão",
	cash: "Dinheiro",
	other: "Outro",
};

export const METHODS = Object.entries(METHOD).map(([value, label]) => ({
	value,
	label,
}));

export function isMethod(value: string | null): value is Method {
	return value !== null && Object.hasOwn(METHOD, value);
}

const INSTALLMENT_STATUS: Record<
	AgreementInstallment["status"],
	{ label: string; tone: "neutral" | "success" | "danger" }
> = {
	open: { label: "A vencer", tone: "neutral" },
	overdue: { label: "Atrasada", tone: "danger" },
	paid: { label: "Paga", tone: "success" },
	cancelled: { label: "Cancelada", tone: "neutral" },
};

export function installmentStatus(
	{ status, dueOn }: Pick<AgreementInstallment, "status" | "dueOn">,
	today: string,
) {
	return status === "open" && dueOn === today
		? { label: "Vence hoje", tone: "warning" as const }
		: INSTALLMENT_STATUS[status];
}
