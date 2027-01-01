import { Button } from "@rito/ui/components/button";
import { Notice } from "@rito/ui/components/notice";
import { PageHeader } from "@rito/ui/components/page-header";
import { useState } from "react";
import { api, unwrap } from "@/lib/api.ts";
import { courtOption } from "@/lib/courts.ts";
import { formatCivilDate, todayInOffice } from "@/lib/format.ts";
import { useDecision } from "@/lib/use-decision.ts";
import { describeDates } from "../-dates.ts";
import {
	changedFields,
	type DeadlineFields,
	EMPTY_CALCULATION,
	fromCalculation,
} from "../-deadline-values.ts";
import {
	type Deadline,
	type DeadlineDetail,
	deadlinesKey,
} from "../-queries.ts";
import { DeadlineForm } from "./deadline-form.tsx";

function toFields(deadline: DeadlineDetail): DeadlineFields {
	const { calculation, caseId, caseTitle, courtCode, alternative } = deadline;
	const filled = calculation
		? fromCalculation(
				calculation.input,
				courtOption(calculation.input.courtCode),
			)
		: {
				...EMPTY_CALCULATION,
				court: courtCode ? courtOption(courtCode) : null,
			};
	const askCounting = Boolean(
		alternative && alternative.counting !== filled.counting,
	);
	return {
		...filled,
		// A dúvida é justamente esta: se viesse preenchida, passaria por respondida.
		...(askCounting && { counting: "" }),
		title: deadline.title,
		case: caseId
			? { value: caseId, label: caseTitle ?? "Caso vinculado" }
			: null,
		mode: deadline.needsReading || askCounting ? "calculate" : "keep",
		otherDate: false,
		dueOn: deadline.needsReading ? "" : deadline.dueOn,
		notes: deadline.notes ?? "",
		reason: "",
	};
}

export function EditDeadline({
	deadline,
	version,
	changed,
	onAccept,
	onClose,
	onSaved,
}: {
	deadline: DeadlineDetail;
	version: number;
	/** O prazo mudou depois da `version` que a pessoa viu. */
	changed: boolean;
	onAccept: () => void;
	onClose: () => void;
	onSaved: (version: number) => void;
}) {
	const decide = useDecision(deadlinesKey);
	// O prazo se atualiza sozinho; o formulário continua com o que a pessoa abriu.
	const [initial] = useState(() => toFields(deadline));
	const { date, when, later } = describeDates(deadline, todayInOffice());
	const pending = deadline.status === "proposed" || deadline.status === "open";
	return (
		<>
			<PageHeader
				title={deadline.needsReading ? "Definir o prazo" : "Alterar prazo"}
			/>
			<DeadlineForm
				{...(!deadline.needsReading && { currentDueOn: deadline.dueOn })}
				doubt={
					later &&
					`Este prazo ${when}, ${formatCivilDate(date)}, ou em ${formatCivilDate(later)}. Ninguém decidiu ainda.`
				}
				initial={initial}
				onCancel={onClose}
				onSubmit={async (payload) => {
					let saved: Deadline | undefined;
					await decide(async () => {
						saved = await unwrap(
							api.PATCH("/deadlines/{id}", {
								params: { path: { id: deadline.id } },
								body: { version, ...changedFields(initial, payload) },
							}),
						);
					}, "Prazo alterado.");
					if (saved) onSaved(saved.version);
				}}
			>
				{changed && (
					<Notice tone="danger" title="Este prazo mudou enquanto você alterava">
						<p>
							{pending
								? `Agora ${when}, ${formatCivilDate(date)}. O que você digitou continua aqui. Confira antes de salvar.`
								: "Ele já foi cumprido ou dispensado, e não dá mais para alterar."}
						</p>
						{pending && (
							<Button variant="outline" size="sm" onClick={onAccept}>
								Já conferi
							</Button>
						)}
					</Notice>
				)}
			</DeadlineForm>
		</>
	);
}
