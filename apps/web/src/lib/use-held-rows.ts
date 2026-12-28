import { useEffect, useRef, useState } from "react";

const HOLD_MS = 4_000;

/**
 * Lista em que a ação tira a linha do lugar. A linha fica onde estava por alguns segundos depois da ação,
 * para o segundo toque de um clique duplo não cair na linha de baixo.
 *
 * Use as `rows` devolvidas no lugar das originais, e faça a ação por `keepInPlace`.
 */
export function useHeldRows<Row extends { id: string }>(rows: readonly Row[]) {
	const [held, setHeld] = useState<{ row: Row; index: number }[]>([]);
	const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
	useEffect(() => () => clearTimeout(timer.current), []);

	const ids = new Set(held.map(({ row }) => row.id));
	const shown = rows.filter(({ id }) => !ids.has(id));
	for (const { row, index } of [...held].sort((a, b) => a.index - b.index)) {
		shown.splice(index, 0, row);
	}

	/** `act` devolve `false` se nada mudou; aí a linha volta a acompanhar a lista. */
	async function keepInPlace(
		row: Row,
		act: () => Promise<boolean>,
	): Promise<boolean> {
		clearTimeout(timer.current);
		const index = shown.findIndex(({ id }) => id === row.id);
		setHeld((current) =>
			current.some((item) => item.row.id === row.id)
				? current
				: [...current, { row, index }],
		);
		let done = false;
		try {
			done = await act();
			return done;
		} finally {
			if (!done) {
				setHeld((current) => current.filter((item) => item.row.id !== row.id));
			}
			clearTimeout(timer.current);
			timer.current = setTimeout(() => setHeld([]), HOLD_MS);
		}
	}

	return { rows: shown, keepInPlace };
}
