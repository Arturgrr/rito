import { Button } from "@rito/ui/components/button";
import { DialogClose, DialogFooter } from "@rito/ui/components/dialog";
import { Notice } from "@rito/ui/components/notice";
import { addMonths, isCivilDate } from "@rito/ui/lib/civil-date";
import { useStore } from "@tanstack/react-form";
import { useQuery } from "@tanstack/react-query";
import { z } from "zod";
import { revalidateLogic, useAppForm } from "@/components/form.tsx";
import { LimitedList } from "@/components/limited-list.tsx";
import { QueryView } from "@/components/query-view.tsx";
import { api, unwrap } from "@/lib/api.ts";
import { formatCivilDate, formatMoney, todayInOffice } from "@/lib/format.ts";
import { type Agreement, closingPreviewQuery } from "../-queries.ts";
import { useFormAction } from "../-use-form-action.ts";

export function CloseForm({
	agreement: { id, endsOn: agreedEnd },
	onDone,
}: {
	agreement: Pick<Agreement, "id" | "endsOn">;
	onDone: () => void;
}) {
	const submit = useFormAction(onDone);
	const today = todayInOffice();
	const latest = addMonths(today, 12);
	const form = useAppForm({
		defaultValues: { endsOn: today, reason: "" },
		validationLogic: revalidateLogic(),
		validators: {
			onDynamic: z.object({
				endsOn: z.iso
					.date("Informe o último dia do contrato.")
					.refine(
						(date) => date <= latest,
						"Encerre com no máximo um ano de antecedência.",
					),
				reason: z
					.string()
					.trim()
					.max(500, "Escreva no máximo 500 letras.")
					.refine(
						(text) => text === "" || text.length >= 3,
						"Escreva um pouco mais ou deixe em branco.",
					),
			}),
		},
		onSubmit: ({ value }) =>
			submit(
				() =>
					unwrap(
						api.POST("/finance/agreements/{id}/close", {
							params: { path: { id } },
							body: {
								endsOn: value.endsOn,
								reason: value.reason.trim() || null,
							},
						}),
					),
				"Contrato encerrado.",
			),
	});
	const chosen = useStore(form.store, ({ values }) => values.endsOn);
	const canPreview = isCivilDate(chosen) && chosen <= latest;
	const preview = useQuery({
		...closingPreviewQuery(id, chosen),
		enabled: canPreview,
	});
	return (
		<form.AppForm>
			<form.Form>
				<form.AppField name="endsOn">
					{(field) => (
						<field.DateField label="Último dia do contrato" max={latest} />
					)}
				</form.AppField>
				{canPreview && (
					<QueryView query={preview}>
						{({ endsOn, cancelledCents, installments }) => (
							<>
								{agreedEnd !== null && agreedEnd <= chosen && (
									<Notice
										tone="info"
										title={`Este contrato já termina em ${formatCivilDate(endsOn)}`}
									>
										Essa data continua valendo. Encerrar não cria nenhuma
										cobrança nova.
									</Notice>
								)}
								{installments.length > 0 ? (
									<section
										aria-label="Parcelas que serão canceladas"
										className="flex flex-col gap-5"
									>
										<p className="font-medium">
											{installments.length === 1
												? "1 parcela será cancelada"
												: `${installments.length} parcelas serão canceladas`}
											, no total de {formatMoney(cancelledCents)}:
										</p>
										<LimitedList items={installments} limit={5}>
											{(item) => (
												<li
													key={item.id}
													className="flex flex-wrap justify-between gap-x-4 py-3.5 tabular-nums"
												>
													<span className="min-w-0 wrap-anywhere">
														{item.description}, vence em{" "}
														{formatCivilDate(item.dueOn)}
													</span>
													<span className="font-medium">
														{formatMoney(item.openCents)}
													</span>
												</li>
											)}
										</LimitedList>
									</section>
								) : (
									<p>Nenhuma parcela será cancelada.</p>
								)}
							</>
						)}
					</QueryView>
				)}
				<Notice tone="warning" title="Não dá para reabrir o contrato depois">
					O que já venceu ou vence até esse dia continua a receber.
				</Notice>
				<form.AppField name="reason">
					{(field) => <field.TextField label="Motivo" optional />}
				</form.AppField>
				<DialogFooter>
					<DialogClose render={<Button variant="outline">Cancelar</Button>} />
					<form.SubmitButton
						variant="destructive"
						// Só confirma quem viu o que vai ser cancelado nesse dia.
						disabled={canPreview && !preview.isSuccess}
					>
						Encerrar contrato
					</form.SubmitButton>
				</DialogFooter>
			</form.Form>
		</form.AppForm>
	);
}
