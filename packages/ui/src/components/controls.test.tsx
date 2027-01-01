import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { Button } from "./button.tsx";
import { Combobox } from "./combobox.tsx";
import { Field } from "./field.tsx";
import { RadioGroup } from "./radio-group.tsx";

afterEach(cleanup);

test("cada opção tem o próprio nome, não o do campo", () => {
	render(
		<Field label="Tipo">
			<RadioGroup
				value="a"
				onValueChange={() => undefined}
				options={[
					{ value: "a", label: "Audiência", description: "No fórum ou online" },
					{ value: "b", label: "Reunião" },
				]}
			/>
		</Field>,
	);
	expect(screen.getByRole("radio", { name: "Audiência" })).toBeTruthy();
	expect(screen.getByRole("radio", { name: "Reunião" })).toBeTruthy();
});

test("o botão da lista tem nome e abre por teclado ou leitor de tela", async () => {
	render(
		<Field label="Caso">
			<Combobox
				options={[{ value: "1", label: "Inventário" }]}
				value={null}
				onValueChange={() => undefined}
			/>
		</Field>,
	);
	const button = screen.getByRole("button", { name: "Abrir a lista" });
	expect(button.tabIndex).toBe(0);
	// Enter num botão chega como clique com `detail` zero.
	fireEvent.click(button, { detail: 0 });
	expect(
		await screen.findByRole("option", { name: "Inventário" }),
	).toBeTruthy();
});

test("botão trabalhando mantém o foco e ignora o segundo clique", () => {
	const onClick = vi.fn();
	const { rerender } = render(<Button onClick={onClick}>Salvar</Button>);
	const button = screen.getByRole("button", { name: "Salvar" });
	button.focus();
	rerender(
		<Button pending onClick={onClick}>
			Salvar
		</Button>,
	);
	fireEvent.click(button);
	expect(document.activeElement).toBe(button);
	expect(onClick).not.toHaveBeenCalled();
});
