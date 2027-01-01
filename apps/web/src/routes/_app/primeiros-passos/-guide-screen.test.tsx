// @vitest-environment jsdom

import { fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, test } from "vitest";
import { closeScreen } from "../-test-browser.ts";
import { emptyPage, openScreen } from "../-test-screen.tsx";

afterEach(closeScreen);

const fresh = {
	"GET /notifications/unread-count": { unread: 0 },
	"GET /notifications/push/public-key": { publicKey: null },
	"GET /identity/oab-registrations": [],
	"GET /identity/agent-connections": [],
	"GET /cases/": emptyPage,
	"GET /finance/agreements": emptyPage,
};
const detailsOf = (title: string) =>
	screen.getByRole("heading", { name: title }).closest("details");

test("o guia abre no que falta e avança quando a pessoa marca o passo", async () => {
	const marked: string[] = [];
	await openScreen("/primeiros-passos", {
		...fresh,
		"GET /identity/oab-registrations": [
			{
				id: "01a2ba14-990b-79d3-9333-b6861c1ecf40",
				lawyerName: "Ana Exemplo",
				number: "1",
				state: "MG",
			},
		],
		"GET /identity/onboarding": () => ({ completedSteps: marked }),
		"PUT /identity/onboarding/steps/first_check": () => {
			marked.push("first_check");
			return new Response(null, { status: 204 });
		},
	});
	await screen.findByText("2 de 8 prontos");
	expect(detailsOf("Conferir a primeira busca")?.open).toBe(true);
	expect(detailsOf("Cadastrar sua OAB")?.open).toBe(false);

	fireEvent.click(
		screen.getByRole("button", { name: "Comparei e está igual" }),
	);
	await screen.findByText("3 de 8 prontos");
	await waitFor(() =>
		expect(detailsOf("Conferir como os prazos são contados")?.open).toBe(true),
	);
});

test("se uma consulta falha, o guia avisa em vez de dizer que está pronto", async () => {
	await openScreen("/primeiros-passos", {
		...fresh,
		"GET /identity/onboarding": { completedSteps: [] },
		"GET /identity/agent-connections": Response.json(
			{ code: "forbidden", message: "x" },
			{ status: 403 },
		),
	});
	await screen.findByText("Não deu para conferir tudo que já está pronto");
	await screen.findByText("1 de 8 prontos");
});
