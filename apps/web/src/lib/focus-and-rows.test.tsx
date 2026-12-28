// @vitest-environment jsdom
import {
	act,
	cleanup,
	fireEvent,
	render,
	renderHook,
	screen,
	waitFor,
} from "@testing-library/react";
import { useState } from "react";
import { afterEach, expect, test, vi } from "vitest";
import { useHeldRows } from "./use-held-rows.ts";
import { useKeepFocus } from "./use-keep-focus.ts";

afterEach(() => {
	cleanup();
	vi.useRealTimers();
});

const [first, second, third] = [{ id: "1" }, { id: "2" }, { id: "3" }];

test("a linha concluída fica no lugar por um tempo, para o segundo clique não cair na de baixo", async () => {
	vi.useFakeTimers();
	const { result, rerender } = renderHook(({ rows }) => useHeldRows(rows), {
		initialProps: { rows: [first, second, third] },
	});
	await act(() =>
		result.current.keepInPlace(second, async () => {
			rerender({ rows: [first, third] });
			return true;
		}),
	);
	expect(result.current.rows).toEqual([first, second, third]);
	act(() => vi.advanceTimersByTime(5_000));
	expect(result.current.rows).toEqual([first, third]);
});

test("se a ação falhou, a linha volta a acompanhar a lista", async () => {
	const { result, rerender } = renderHook(({ rows }) => useHeldRows(rows), {
		initialProps: { rows: [first, second] },
	});
	await act(() =>
		result.current
			.keepInPlace(first, () => Promise.reject(new Error("falhou")))
			.catch(() => false),
	);
	rerender({ rows: [second] });
	expect(result.current.rows).toEqual([second]);
});

test("quando o botão em foco some, o foco vai para a parte da tela mais próxima", async () => {
	function Screen() {
		useKeepFocus("#conteudo");
		const [shown, setShown] = useState(true);
		return (
			<main id="conteudo">
				<ul aria-label="Tarefas">
					<li>Outra</li>
					{shown && (
						<li>
							<button type="button" onClick={() => setShown(false)}>
								Concluir
							</button>
						</li>
					)}
				</ul>
			</main>
		);
	}
	render(<Screen />);
	const button = screen.getByText("Concluir");
	button.focus();
	fireEvent.click(button);
	await waitFor(() =>
		expect(document.activeElement).toBe(screen.getByLabelText("Tarefas")),
	);
});
