import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, expect, test, vi } from "vitest";
import { DateField } from "./date-field.tsx";
import { Field } from "./field.tsx";

afterEach(cleanup);

function setup(initial = "") {
	const onChange = vi.fn();
	function Example() {
		const [value, setValue] = useState(initial);
		return (
			<Field label="Data do prazo">
				<DateField
					value={value}
					onValueChange={(next) => {
						setValue(next);
						onChange(next);
					}}
				/>
			</Field>
		);
	}
	render(<Example />);
	const input = screen.getByLabelText<HTMLInputElement>("Data do prazo");
	return { input, onChange };
}

function type(input: HTMLInputElement, text: string) {
	for (const char of text) {
		fireEvent.change(input, { target: { value: input.value + char } });
	}
}

test("digitar só os números devolve a data civil", () => {
	const { input, onChange } = setup();
	type(input, "09032026");
	expect(input.value).toBe("09/03/2026");
	expect(onChange).toHaveBeenLastCalledWith("2026-03-09");
});

test("data que não existe volta como texto, para a validação reprovar", () => {
	const { input, onChange } = setup();
	type(input, "31022026");
	expect(onChange).toHaveBeenLastCalledWith("31/02/2026");
});

test("apagar um número no meio não reescreve o resto", () => {
	const { input } = setup("2026-03-09");
	fireEvent.change(input, { target: { value: "0/03/2026" } });
	expect(input.value).toBe("0/03/2026");
});

test("o calendário abre no dia escolhido e anda pelo teclado", async () => {
	const { input, onChange } = setup("2026-02-28");
	fireEvent.click(screen.getByLabelText("Escolher no calendário"));
	const day = await screen.findByLabelText("sábado, 28 de fevereiro de 2026");
	fireEvent.keyDown(day, { key: "ArrowRight" });
	const next = screen.getByLabelText("domingo, 1 de março de 2026");
	expect(document.activeElement).toBe(next);
	fireEvent.click(next);
	expect(onChange).toHaveBeenLastCalledWith("2026-03-01");
	expect(input.value).toBe("01/03/2026");
});
