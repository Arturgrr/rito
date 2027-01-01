import {
	cleanup,
	fireEvent,
	render,
	screen,
	waitFor,
} from "@testing-library/react";
import { useState } from "react";
import { afterEach, expect, test } from "vitest";
import { Button } from "./button.tsx";
import { ConfirmAction } from "./confirm-action.tsx";
import { Dialog, DialogContent, DialogTrigger } from "./dialog.tsx";
import { useUnsavedChanges } from "./discard-guard.tsx";

afterEach(cleanup);

function Note() {
	const [text, setText] = useState("");
	useUnsavedChanges(() => text !== "");
	return (
		<input
			aria-label="Nota"
			value={text}
			onChange={(event) => setText(event.currentTarget.value)}
		/>
	);
}

async function openNote() {
	render(
		<Dialog>
			<DialogTrigger>Abrir</DialogTrigger>
			<DialogContent title="Nova nota">
				<Note />
			</DialogContent>
		</Dialog>,
	);
	fireEvent.click(screen.getByText("Abrir"));
	return screen.findByLabelText("Nota");
}

test("fechar com algo digitado pergunta, e continuar mantém o texto", async () => {
	const input = await openNote();
	fireEvent.change(input, { target: { value: "ligar para a cliente" } });
	fireEvent.click(screen.getByLabelText("Fechar"));
	fireEvent.click(await screen.findByText("Continuar editando"));
	await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
	expect(screen.getByLabelText<HTMLInputElement>("Nota").value).toBe(
		"ligar para a cliente",
	);
});

test("sair sem salvar fecha a janela de verdade", async () => {
	const input = await openNote();
	fireEvent.change(input, { target: { value: "x" } });
	fireEvent.click(screen.getByLabelText("Fechar"));
	fireEvent.click(
		await screen.findByRole("button", { name: "Sair sem salvar" }),
	);
	await waitFor(() => expect(screen.queryByLabelText("Nota")).toBeNull());
});

test("sem nada digitado, fecha direto", async () => {
	await openNote();
	fireEvent.click(screen.getByLabelText("Fechar"));
	await waitFor(() => expect(screen.queryByLabelText("Nota")).toBeNull());
	expect(screen.queryByRole("alertdialog")).toBeNull();
});

test("trocar a ação no mesmo lugar fecha a pergunta aberta", async () => {
	const action = (label: string) => (
		<ConfirmAction
			trigger={<Button>{label}</Button>}
			title={`${label}?`}
			confirmLabel={label}
			onConfirm={async () => undefined}
		/>
	);
	const { rerender } = render(action("Dispensar"));
	fireEvent.click(screen.getByText("Dispensar"));
	await screen.findByRole("alertdialog");
	rerender(action("Reabrir"));
	expect(screen.queryByRole("alertdialog")).toBeNull();
});
