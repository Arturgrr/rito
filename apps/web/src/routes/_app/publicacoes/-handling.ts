import type { QueryClient } from "@tanstack/react-query";
import { type Deadline, deadlinesKey } from "../prazos/-queries.ts";

/** O que perguntar antes de marcar a publicação como tratada. `undefined`: não deu para ler os prazos. */
export function checkBeforeHandling(
	deadlines: readonly unknown[] | undefined,
): { title: string; message: string } | null {
	if (!deadlines) {
		return {
			title: "Não deu para conferir os prazos desta publicação",
			message:
				"Veja se há prazo a cumprir antes de marcar. Nenhum prazo será dispensado junto.",
		};
	}
	if (deadlines.length === 0) {
		return {
			title: "Nenhum prazo foi criado a partir desta publicação",
			message: "Marcar mesmo assim?",
		};
	}
	return null;
}

export interface Unconfirmed {
	/** Só pedem que alguém leia a publicação. */
	readings: Deadline[];
	/** Têm data sugerida. */
	suggestions: Deadline[];
}

export function pickUnconfirmed(deadlines: readonly Deadline[]): Unconfirmed {
	// Os que ainda podem estar correndo primeiro: em lista cortada, são os que não podem ficar escondidos.
	const proposed = deadlines
		.filter(({ status }) => status === "proposed")
		.sort((a, b) => b.earliestOn.localeCompare(a.earliestOn));
	return {
		readings: proposed.filter(({ needsReading }) => needsReading),
		suggestions: proposed.filter(({ needsReading }) => !needsReading),
	};
}

export interface DismissChoice {
	readings: boolean;
	suggestions: boolean;
}

/** Sugestão com data pode ser prazo de verdade: só sai se a pessoa marcar. */
export const DEFAULT_CHOICE: DismissChoice = {
	readings: true,
	suggestions: false,
};

/** O que a tela não chegou a mostrar nunca é dispensado. */
export function toDismiss(
	choice: DismissChoice,
	{ readings, suggestions }: Unconfirmed,
): "nothing" | "readings" | "suggestions" {
	if (choice.suggestions && suggestions.length > 0) return "suggestions";
	return choice.readings && readings.length > 0 ? "readings" : "nothing";
}

/** Os prazos são dispensados logo depois da resposta, em segundo plano. */
export function refreshDeadlinesSoon(queryClient: QueryClient) {
	for (const delay of [0, 2_000, 8_000]) {
		setTimeout(
			() => void queryClient.invalidateQueries({ queryKey: [...deadlinesKey] }),
			delay,
		);
	}
}
