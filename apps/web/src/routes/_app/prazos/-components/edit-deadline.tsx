import { PageHeader } from "@rito/ui/components/page-header";
import { api, unwrap } from "@/lib/api.ts";
import { courtOption } from "@/lib/courts.ts";
import { useDecision } from "@/lib/use-decision.ts";
import { EMPTY_CALCULATION, fromCalculation } from "../-deadline-values.ts";
import {
	type Deadline,
	type DeadlineDetail,
	deadlinesKey,
} from "../-queries.ts";
import { DeadlineForm } from "./deadline-form.tsx";

export function EditDeadline({
	deadline,
	version,
	onClose,
	onSaved,
}: {
	deadline: DeadlineDetail;
	version: number;
	onClose: () => void;
	onSaved: (version: number) => void;
}) {
	const decide = useDecision(deadlinesKey);
	const { calculation, caseId, caseTitle } = deadline;
	return (
		<>
			<PageHeader title="Alterar prazo" />
			<DeadlineForm
				currentDueOn={deadline.dueOn}
				initial={{
					...(calculation
						? fromCalculation(
								calculation.input,
								courtOption(calculation.input.courtCode),
							)
						: EMPTY_CALCULATION),
					title: deadline.title,
					case: caseId
						? { value: caseId, label: caseTitle ?? "Caso vinculado" }
						: null,
					mode: "keep",
					otherDate: false,
					dueOn: deadline.dueOn,
					notes: deadline.notes ?? "",
					reason: "",
				}}
				onCancel={onClose}
				onSubmit={async ({ reason, ...payload }) => {
					let saved: Deadline | undefined;
					await decide(async () => {
						saved = await unwrap(
							api.PATCH("/deadlines/{id}", {
								params: { path: { id: deadline.id } },
								body: { version, ...payload, ...(reason && { reason }) },
							}),
						);
					}, "Prazo alterado.");
					// Conflito: volta para o detalhe, que mostra o que mudou.
					if (saved) onSaved(saved.version);
					else onClose();
				}}
			/>
		</>
	);
}
