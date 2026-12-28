// @vitest-environment jsdom
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { closeScreen } from "../-test-browser.ts";
import { emptyPage, openScreen } from "../-test-screen.tsx";
import type { SyncOverview } from "../publicacoes/-queries.ts";
import type { CaseDetail } from "./-queries.ts";

afterEach(closeScreen);

const caseId = "01a2ba14-990b-79d3-9333-b6861c1ecf10";
const clientId = "01a2ba14-990b-79d3-9333-b6861c1ecf11";
const noticeId = "01a2ba14-990b-79d3-9333-b6861c1ecf12";
const proceedingId = "01a2ba14-990b-79d3-9333-b6861c1ecf13";
const appointmentId = "01a2ba14-990b-79d3-9333-b6861c1ecf14";

const legalCase: CaseDetail = {
	id: caseId,
	title: "Divórcio de exemplo",
	area: "family",
	status: "active",
	clientIds: [clientId],
	clients: [{ id: clientId, name: "Maria Exemplo" }],
	proceedings: [
		{
			id: proceedingId,
			caseId,
			cnjNumber: "00000016520268130024",
			courtCode: "TJMG",
			instance: null,
			proceedingClass: null,
			courtUnit: null,
			sealed: false,
			monitored: true,
			createdAt: "2027-01-04T12:00:00.000Z",
		},
	],
	opposingParty: null,
	description: null,
	urgencyNotes: null,
	agentAccess: "default",
	visibleToAgents: true,
	closedAt: null,
	createdAt: "2027-01-04T12:00:00.000Z",
	updatedAt: "2027-01-04T12:00:00.000Z",
};

const sync: SyncOverview = {
	coverage: "oab",
	sources: [
		{ source: "djen", status: "ok", lastSuccessAt: null, detail: null },
		{
			source: "datajud",
			status: "never_ran",
			lastSuccessAt: null,
			detail: "DataJud desligado.",
		},
	],
	targets: [],
	problems: [],
};

const answers = {
	[`GET /cases/${caseId}`]: legalCase,
	[`GET /cases/${caseId}/timeline`]: emptyPage,
	"GET /courts/sync": sync,
	"GET /courts/notices": emptyPage,
	"GET /deadlines/": emptyPage,
	"GET /agenda/appointments": emptyPage,
	"GET /finance/agreements": emptyPage,
};

const hrefOf = async (name: string) =>
	(await screen.findByRole("link", { name })).getAttribute("href");

test("o caso volta para o cliente ou o compromisso de onde a pessoa veio", async () => {
	await openScreen(`/casos/${caseId}?cliente=${clientId}`, answers);
	await waitFor(() =>
		expect(screen.getAllByRole("link", { name: "Maria Exemplo" })).toHaveLength(
			2,
		),
	);
	await closeScreen();
	await openScreen(`/casos/${caseId}?compromisso=${appointmentId}`, answers);
	expect(await hrefOf("Compromisso")).toBe(`/agenda?id=${appointmentId}`);
});

test("o caso volta para a lista de onde a pessoa veio, na mesma página", async () => {
	const router = await openScreen("/casos?pagina=2", {
		...answers,
		"GET /cases/": { items: [], page: 2, pageSize: 20, total: 21 },
	});
	await router.navigate({ to: "/casos/$id", params: { id: caseId } });
	await screen.findByRole("heading", { level: 1, name: /./ });
	const back = screen
		.getAllByRole("link", { name: "Casos" })
		.map((link) => link.getAttribute("href"));
	expect(back).toContain("/casos?pagina=2");
});

test("o novo prazo volta para a publicação ou o caso de onde a pessoa veio", async () => {
	await openScreen(
		`/prazos/novo?caso=${caseId}&publicacao=${noticeId}`,
		answers,
	);
	expect(await hrefOf("Publicação")).toBe(`/publicacoes?id=${noticeId}`);
	await closeScreen();
	const router = await openScreen(`/prazos/novo?caso=${caseId}`, answers);
	expect(await hrefOf("Caso")).toBe(`/casos/${caseId}`);
	fireEvent.click(await screen.findByRole("button", { name: "Cancelar" }));
	await waitFor(() =>
		expect(router.state.location.pathname).toBe(`/casos/${caseId}`),
	);
});

test("o caso abre um novo prazo já com o caso e o tribunal", async () => {
	await openScreen(`/casos/${caseId}`, answers);
	expect(await hrefOf("Novo prazo")).toBe(
		`/prazos/novo?caso=${caseId}&tribunal=TJMG`,
	);
});

test("cadastrar processo não promete andamento com o DataJud desligado e atualiza as consultas", async () => {
	const syncs = vi.fn(() => sync);
	await openScreen(`/casos/${caseId}`, {
		...answers,
		"GET /courts/sync": syncs,
		[`POST /cases/${caseId}/proceedings`]: {
			...legalCase.proceedings[0],
			id: noticeId,
			courtCode: "TRT3",
		},
	});
	fireEvent.click(
		await screen.findByRole("button", { name: "Cadastrar processo" }),
	);
	const dialog = await screen.findByRole("dialog");
	await screen.findByText(/sem consulta ao DataJud agora/);
	expect(dialog.textContent).not.toContain("procura no DataJud");
	fireEvent.change(screen.getByLabelText("Número do processo"), {
		target: { value: "0000002-50.2026.5.03.0001" },
	});
	await screen.findByText("Número conferido. Tribunal: TRT3.");

	const before = syncs.mock.calls.length;
	const submit = dialog.querySelector("button[type=submit]");
	if (!submit) throw new Error("no submit button");
	fireEvent.click(submit);
	await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
	expect(syncs.mock.calls.length).toBeGreaterThan(before);
});

test("falha ao remover processo avisa uma vez só", async () => {
	const message = "Este processo já tem andamentos e não pode ser removido.";
	await openScreen(`/casos/${caseId}`, {
		...answers,
		[`DELETE /cases/proceedings/${proceedingId}`]: () =>
			Response.json({ code: "unprocessable", message }, { status: 422 }),
	});
	fireEvent.click(await screen.findByRole("button", { name: /Mais opções/ }));
	fireEvent.click(await screen.findByRole("menuitem", { name: /Remover/ }));
	fireEvent.click(
		await screen.findByRole("button", { name: "Remover processo" }),
	);
	await waitFor(() => expect(screen.getAllByText(message)).toHaveLength(1));
	expect(screen.getByRole("alertdialog").textContent).not.toContain(message);
});

test("registra um andamento à mão no único processo do caso", async () => {
	const sent = vi.fn(async (request: Request) => {
		expect(await request.json()).toMatchObject({
			title: "Juntada de petição",
			detail: null,
		});
		return new Response(null, { status: 204 });
	});
	await openScreen(`/casos/${caseId}?aba=historico`, {
		...answers,
		[`POST /cases/proceedings/${proceedingId}/movements`]: sent,
	});
	fireEvent.click(
		await screen.findByRole("button", { name: "Registrar andamento" }),
	);
	const dialog = await screen.findByRole("dialog");
	fireEvent.change(screen.getByLabelText("Andamento"), {
		target: { value: "Juntada de petição" },
	});
	const submit = dialog.querySelector("button[type=submit]");
	if (!submit) throw new Error("no submit button");
	fireEvent.click(submit);
	await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
	expect(sent).toHaveBeenCalledOnce();
});

test("página que não existe mais volta para a última, em casos e em clientes", async () => {
	const beyond = (request: Request) => {
		const page = Number(new URL(request.url).searchParams.get("page"));
		return { items: [], page, pageSize: 20, total: 21 };
	};
	const lists = { "GET /cases/": beyond, "GET /clients/": beyond };
	for (const path of ["/casos", "/clientes"]) {
		const router = await openScreen(`${path}?pagina=5`, lists);
		await waitFor(() =>
			expect(router.state.location.href).toContain("pagina=2"),
		);
		await closeScreen();
	}
});
