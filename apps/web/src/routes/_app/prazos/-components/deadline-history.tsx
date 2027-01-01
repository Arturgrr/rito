import { Disclosure } from "@/components/disclosure.tsx";
import { formatCivilDate, formatInstant } from "@/lib/format.ts";
import { useActorName } from "@/lib/use-actor-name.ts";
import type { DeadlineDetail } from "../-queries.ts";

type Entry = DeadlineDetail["history"][number];

const ACTIONS: Record<string, string> = {
	created: "Prazo criado",
	proposed: "Prazo sugerido",
	confirmed: "Prazo confirmado",
	edited: "Prazo alterado",
	completed: "Marcado como cumprido",
	dismissed: "Dispensado",
	reopened: "Reaberto",
	case_linked: "Ligado ao caso pelo número do processo",
	recalculated: "O Rito refez a conta com dados novos do caso",
	closure_removed: "Um feriado usado na conta foi apagado",
	notice_rectified: "O tribunal alterou a publicação",
	notice_cancelled: "O tribunal cancelou a publicação",
	notice_reactivated: "O tribunal reativou a publicação",
};

function describeChanges(changes: Entry["changes"]): string[] {
	const lines: string[] = [];
	const date = (value: string | null) =>
		value ? formatCivilDate(value) : "sem data";
	const { dueOn, calculatedDueOn, title, notes, caseId } = changes;
	if (dueOn) {
		lines.push(
			dueOn.from
				? `Vencimento: de ${date(dueOn.from)} para ${date(dueOn.to)}`
				: `Vencimento: ${date(dueOn.to)}`,
		);
	}
	if (calculatedDueOn) {
		lines.push(
			calculatedDueOn.from
				? `Data calculada: de ${date(calculatedDueOn.from)} para ${date(calculatedDueOn.to)}`
				: `Data calculada: ${date(calculatedDueOn.to)}`,
		);
	}
	if (title) lines.push(`Nome: de “${title.from}” para “${title.to}”`);
	if (notes) lines.push("Anotações alteradas");
	if (caseId) lines.push(caseId.to ? "Caso alterado" : "Caso desvinculado");
	return lines;
}

export function DeadlineHistory({ history }: { history: readonly Entry[] }) {
	const actorName = useActorName();
	return (
		<Disclosure title="Histórico">
			<ol className="divide-y">
				{history.map((entry) => (
					<li key={`${entry.occurredAt} ${entry.action}`} className="py-3">
						<p className="font-medium">
							{ACTIONS[entry.action] ?? "Prazo atualizado"}
						</p>
						<p className="text-muted-foreground">
							{actorName(entry.actorKind, entry.actorUserId)},{" "}
							{formatInstant(entry.occurredAt)}
						</p>
						{describeChanges(entry.changes).map((line) => (
							<p key={line} className="wrap-anywhere">
								{line}
							</p>
						))}
						{entry.reason && (
							<p className="wrap-anywhere">Motivo: {entry.reason}</p>
						)}
					</li>
				))}
			</ol>
		</Disclosure>
	);
}
