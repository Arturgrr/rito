import { Disclosure } from "@/components/disclosure.tsx";
import { formatCivilDate, formatCnj, formatInstant } from "@/lib/format.ts";
import { useActorName } from "@/lib/use-actor-name.ts";
import type { NoticeDetail } from "../-queries.ts";

type Entry = NoticeDetail["history"][number];

const ACTIONS: Record<Entry["action"], string> = {
	handled: "Marcada como tratada",
	unhandled: "Voltou para esperando decisão",
	linked: "Vinculada a um caso",
	unlinked: "Desvinculada do caso",
	copy_received: "Chegou outra cópia desta publicação",
	rectified: "O tribunal alterou a publicação",
	cancelled: "O tribunal cancelou a publicação",
	reactivated: "O tribunal reativou a publicação",
};

const DISMISSED = {
	nothing: null,
	readings: "Os lembretes de leitura foram dispensados junto.",
	suggestions:
		"Os lembretes de leitura e as sugestões de prazo foram dispensados junto.",
} as const;

/** O que o tribunal mudou aparece antes, com o texto antigo; o que o escritório fez, também. */
export function NoticeHistory({ history }: { history: readonly Entry[] }) {
	const actorName = useActorName();
	if (history.length === 0) return null;
	return (
		<Disclosure title="Histórico">
			<ol className="divide-y">
				{[...history].reverse().map((entry) => (
					<li key={`${entry.at} ${entry.action}`} className="space-y-1 py-3">
						<p className="font-medium">{ACTIONS[entry.action]}</p>
						<p className="text-muted-foreground">
							{entry.userId ? `${actorName("user", entry.userId)}, ` : ""}
							{formatInstant(entry.at)}
						</p>
						{entry.note && (
							<p className="wrap-anywhere whitespace-pre-wrap">{entry.note}</p>
						)}
						{entry.dismiss && DISMISSED[entry.dismiss] && (
							<p>{DISMISSED[entry.dismiss]}</p>
						)}
						{entry.previous && <Previous previous={entry.previous} />}
					</li>
				))}
			</ol>
		</Disclosure>
	);
}

function Previous({ previous }: { previous: NonNullable<Entry["previous"]> }) {
	return (
		<Disclosure title="Ver como era antes">
			<div className="space-y-2 border-l-4 pl-4">
				<p className="tabular-nums">
					{previous.kind}. Disponibilizada em{" "}
					{formatCivilDate(previous.availableOn)}, publicada em{" "}
					{formatCivilDate(previous.publishedOn)}
					{previous.cnjNumber && `, processo ${formatCnj(previous.cnjNumber)}`}.
				</p>
				<p className="wrap-anywhere whitespace-pre-wrap">{previous.text}</p>
			</div>
		</Disclosure>
	);
}
