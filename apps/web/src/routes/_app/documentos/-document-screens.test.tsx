// @vitest-environment jsdom

import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { closeScreen } from "../-test-browser.ts";
import { emptyPage, openScreen } from "../casos/-testing.tsx";
import type { DocumentDetails, DocumentWithContent } from "./-queries.ts";

afterEach(async () => {
	await closeScreen();
	sessionStorage.clear();
});

const id = "01a2ba14-990b-79d3-9333-b6861c1ecf20";
const caseId = "01a2ba14-990b-79d3-9333-b6861c1ecf21";
const fileId = "01a2ba14-990b-79d3-9333-b6861c1ecf22";
const at = "2027-01-04T12:00:00.000Z";

const version = (number: number): DocumentDetails["latestVersion"] => ({
	number,
	authorKind: "user",
	authorUserId: id,
	agentClientId: null,
	note: null,
	createdAt: at,
});
const document: DocumentDetails = {
	id,
	title: "Petição de exemplo",
	kind: "motion",
	status: "draft",
	createdByKind: "user",
	caseId,
	clientId: null,
	proceedingId: null,
	oabRegistrationId: null,
	revision: 1,
	latestVersion: version(2),
	approval: null,
	filing: null,
	createdAt: at,
	updatedAt: at,
};
const current = {
	document,
	version: version(2),
	content: "Texto atual",
} satisfies DocumentWithContent;

const answers = {
	"GET /notifications/unread-count": { unread: 0 },
	"GET /identity/members": [],
	"GET /documents/fields": [
		{ field: "cliente.nome", label: "Nome do cliente" },
	],
	[`GET /documents/${id}`]: current,
	[`GET /documents/${id}/versions`]: [version(2), version(1)],
	[`GET /documents/${id}/versions/1`]: {
		version: version(1),
		content: "Texto antigo",
	},
	[`GET /documents/${id}/preview`]: { html: "<p>x</p>", missingFields: [] },
	[`GET /cases/${caseId}`]: {
		id: caseId,
		title: "Caso de exemplo",
		clients: [],
	},
};

const textbox = async () =>
	screen.findByLabelText<HTMLTextAreaElement>("Texto do documento");

test("usar uma versão antiga de novo não perde o texto ao recarregar a tela", async () => {
	const router = await openScreen(
		`/documentos/${id}?modo=editar&versao=1`,
		answers,
	);
	expect((await textbox()).value).toBe("Texto antigo");
	// Com a versão no endereço, recarregar traria o texto antigo por cima do novo.
	await waitFor(() =>
		expect(router.state.location.search).toEqual({ modo: "editar" }),
	);
	expect((await textbox()).value).toBe("Texto antigo");
	fireEvent.change(await textbox(), { target: { value: "Texto refeito" } });

	await closeScreen();
	await openScreen(router.state.location.href, answers);
	expect((await textbox()).value).toBe("Texto refeito");
});

test("texto recuperado vem antes da versão escolhida, e dá para trocar", async () => {
	await openScreen(`/documentos/${id}?modo=editar`, answers);
	fireEvent.change(await textbox(), { target: { value: "Não salvo" } });
	await closeScreen();

	await openScreen(`/documentos/${id}?modo=editar&versao=1`, answers);
	expect((await textbox()).value).toBe("Não salvo");
	fireEvent.click(
		await screen.findByRole("button", { name: "Usar a versão 1" }),
	);
	fireEvent.click(await screen.findByRole("button", { name: "Descartar" }));
	await waitFor(async () =>
		expect((await textbox()).value).toBe("Texto antigo"),
	);
});

test("mostra o texto ainda não salvo com os dados preenchidos", async () => {
	const preview = vi.fn(async (request: Request) => {
		const { content, caseId: about } = await request.json();
		expect(about).toBe(caseId);
		return {
			html: `<p>${content.replace("{{cliente.nome}}", "Maria Exemplo")}</p>`,
			missingFields: [],
		};
	});
	await openScreen(`/documentos/${id}?modo=editar`, {
		...answers,
		"POST /documents/preview": preview,
	});
	fireEvent.change(await textbox(), {
		target: { value: "Autora: {{cliente.nome}}" },
	});
	expect(preview).not.toHaveBeenCalled();
	fireEvent.click(
		screen.getByRole("checkbox", { name: "Mostrar com os dados preenchidos" }),
	);
	await screen.findByText("Autora: Maria Exemplo", {}, { timeout: 3000 });
});

test("sessão vencida ao salvar mantém o texto na tela e oferece entrar de novo", async () => {
	await openScreen(`/documentos/${id}?modo=editar`, {
		...answers,
		[`POST /documents/${id}/versions`]: () =>
			Response.json(
				{ code: "unauthenticated", message: "Entre de novo." },
				{ status: 401 },
			),
	});
	fireEvent.change(await textbox(), { target: { value: "Texto novo" } });
	fireEvent.click(screen.getByRole("button", { name: "Salvar versão" }));
	await screen.findByText("Entre de novo em outra aba");
	expect((await textbox()).value).toBe("Texto novo");
});

test("a lista mostra caso e cliente sem buscar cada um, e volta filtrada", async () => {
	const fetchCase = vi.fn();
	const router = await openScreen("/documentos?busca=exemplo", {
		...answers,
		"GET /documents/": {
			...emptyPage,
			total: 1,
			items: [{ ...document, caseTitle: "Caso de exemplo", clientName: null }],
		},
		[`GET /cases/${caseId}`]: fetchCase,
	});
	await screen.findByText("Caso de exemplo");
	expect(fetchCase).not.toHaveBeenCalled();

	fireEvent.click(screen.getByRole("link", { name: "Petição de exemplo" }));
	const main = await screen.findByRole("main");
	await screen.findByRole("heading", { name: "Petição de exemplo" });
	fireEvent.click(within(main).getByRole("link", { name: "Documentos" }));
	await waitFor(() =>
		expect(router.state.location.search).toEqual({ busca: "exemplo" }),
	);
});

test("arquivo que não baixa explica o motivo na tela, sem sair dela", async () => {
	const search = vi.fn((request: Request) => {
		expect(new URL(request.url).searchParams.get("query")).toBe("contrato");
		return {
			...emptyPage,
			total: 1,
			items: [
				{
					id: fileId,
					name: "contrato.pdf",
					contentType: "application/pdf",
					sizeBytes: 1000,
					caseId,
					caseTitle: "Caso de exemplo",
					clientId: null,
					clientName: null,
					createdAt: at,
				},
			],
		};
	});
	const router = await openScreen("/documentos/arquivos?busca=contrato", {
		...answers,
		"GET /documents/files": search,
		[`GET /documents/files/${fileId}/download`]: () =>
			Response.json(
				{ code: "not_found", message: "O arquivo não está mais guardado." },
				{ status: 404 },
			),
	});
	fireEvent.click(
		await screen.findByRole("button", { name: "Baixar contrato.pdf" }),
	);
	expect((await screen.findByRole("alert")).textContent).toBe(
		"Não deu para baixar. O arquivo não está mais guardado.",
	);
	expect(router.state.location.pathname).toBe("/documentos/arquivos");
});
