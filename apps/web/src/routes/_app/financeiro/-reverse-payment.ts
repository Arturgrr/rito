import { api, unwrap } from "@/lib/api.ts";
import { useDecision } from "@/lib/use-decision.ts";
import { financeKey } from "./-queries.ts";

/** Textos e ação do estorno, iguais no contrato e na lista de recebidos. Use em `NoteDialog`. */
export function useReversePayment() {
	const decide = useDecision(financeKey);
	return (id: string, amount: string) => ({
		title: `Estornar o pagamento de ${amount}?`,
		description:
			"A parcela volta a ficar em aberto. O pagamento continua no histórico, marcado como estornado.",
		noteLabel: "Motivo",
		requiredMessage: "Escreva o motivo do estorno.",
		minLength: 3,
		maxLength: 500,
		confirmLabel: "Estornar pagamento",
		destructive: true,
		onConfirm: (reason: string | null) =>
			decide(
				() =>
					unwrap(
						api.POST("/finance/payments/{id}/reverse", {
							params: { path: { id } },
							body: { reason: reason ?? "" },
						}),
					),
				"Pagamento estornado.",
			),
	});
}
