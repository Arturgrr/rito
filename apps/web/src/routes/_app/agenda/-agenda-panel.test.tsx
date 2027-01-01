// @vitest-environment jsdom
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, test } from "vitest";
import { closeScreen } from "../-test-browser.ts";
import { emptyPage, openScreen } from "../-test-screen.tsx";
import type { AppointmentDetail } from "./-queries.ts";

afterEach(closeScreen);

const id = "01a2ba14-990b-79d3-9333-b6861c1ecf14";
const proposal: AppointmentDetail = {
	id,
	title: "Audiência de exemplo",
	kind: "hearing",
	status: "proposed",
	allDay: false,
	startsAt: "2027-01-04T17:00:00.000Z",
	endsAt: "2027-01-04T18:00:00.000Z",
	startsOn: "2027-01-04",
	endsOn: "2027-01-04",
	location: "Fórum",
	videoUrl: null,
	caseId: null,
	caseTitle: null,
	notes: null,
	proposedByAgent: true,
	conflicts: [],
	history: [],
	createdAt: "2026-12-20T12:00:00.000Z",
};

test("proposta da IA é marcada, e confirmar deixa o foco no compromisso", async () => {
	let current = proposal;
	await openScreen(`/agenda?id=${id}`, {
		"GET /agenda/appointments": emptyPage,
		[`GET /agenda/appointments/${id}`]: () => current,
		[`POST /agenda/appointments/${id}/confirm`]: () => {
			current = { ...proposal, status: "scheduled" };
			return current;
		},
	});
	await screen.findByText("Proposta da IA, falta confirmar");
	fireEvent.click(await screen.findByRole("button", { name: "Confirmar" }));
	fireEvent.click(
		await screen.findByRole("button", { name: "Confirmar compromisso" }),
	);
	await screen.findByRole("button", { name: "Remarcar" });
	// A janela da proposta não vira outra pergunta com o botão no mesmo lugar.
	expect(screen.queryByRole("alertdialog")).toBeNull();
	await waitFor(() =>
		expect(document.activeElement?.textContent).toContain(
			"segunda, 04/01/2027",
		),
	);
});

test("fechar o painel com algo digitado pergunta antes", async () => {
	const router = await openScreen(`/agenda?id=${id}`, {
		"GET /agenda/appointments": emptyPage,
		[`GET /agenda/appointments/${id}`]: proposal,
	});
	fireEvent.click(await screen.findByRole("button", { name: "Editar dados" }));
	fireEvent.change(await screen.findByLabelText("Título"), {
		target: { value: "Outro título" },
	});
	fireEvent.click(screen.getByRole("button", { name: "Fechar" }));
	await screen.findByText("Sair sem salvar?");
	expect(router.state.location.search).toMatchObject({ id });
	fireEvent.click(screen.getByRole("button", { name: "Continuar editando" }));
	expect(screen.getByLabelText<HTMLInputElement>("Título").value).toBe(
		"Outro título",
	);
});

test("mudar o começo leva o fim junto, e ano trocado aparece no campo", async () => {
	await openScreen("/agenda", { "GET /agenda/appointments": emptyPage });
	fireEvent.click(
		await screen.findByRole("button", { name: "Novo compromisso" }),
	);
	const start = await screen.findByLabelText<HTMLInputElement>("Começa às");
	const type = (value: string) => {
		fireEvent.change(start, { target: { value } });
		fireEvent.blur(start);
	};
	const end = () => screen.getByLabelText<HTMLInputElement>("Termina às").value;
	type("14h");
	await waitFor(() => expect(end()).toBe("15:00"));
	type("16:30");
	await waitFor(() => expect(end()).toBe("17:30"));

	fireEvent.change(screen.getByLabelText("Dia"), {
		target: { value: "04/01/2207" },
	});
	fireEvent.click(screen.getByRole("button", { name: "Agendar" }));
	await screen.findByText("Confira o ano: fica a mais de 10 anos de hoje.");
});
