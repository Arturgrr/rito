// @vitest-environment jsdom
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { todayInOffice } from "@/lib/format.ts";
import { closeScreen } from "../-test-browser.ts";
import { emptyPage, openScreen } from "../-test-screen.tsx";
import type { NoticeDetail, SyncOverview } from "../publicacoes/-queries.ts";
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

const notice: NoticeDetail = {
	id: noticeId,
	version: 1,
	origin: "manual",
	status: "active",
	courtCode: "TJMG",
	cnjNumber: "00000016520268130024",
	rawNumber: null,
	proceedingId: null,
	caseId: null,
	caseTitle: null,
	availableOn: "2027-01-04",
	publishedOn: "2027-01-05",
	dateWarnings: [],
	kind: "Intimação",
	court: null,
	secret: true,
	ownershipDoubtful: false,
	republicationOf: null,
	handled: false,
	documentType: null,
	className: null,
	medium: null,
	text: "Texto de exemplo",
	link: null,
	handledAt: null,
	handledBy: null,
	handledNote: null,
	communications: [],
	history: [],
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

test("publicação sem caso leva ao caso novo, já com o processo", async () => {
	await openScreen(`/publicacoes?id=${noticeId}`, {
		...answers,
		"GET /cases/": emptyPage,
		[`GET /courts/notices/${noticeId}`]: notice,
	});
	fireEvent.click(
		await screen.findByRole("button", { name: "Vincular a um caso" }),
	);
	expect(await hrefOf("Criar caso com este processo")).toBe(
		`/casos/novo?publicacao=${noticeId}`,
	);
});

test("publicação cujo processo já está em um caso oferece esse caso", async () => {
	const link = vi.fn(async (request: Request) => {
		expect(await request.json()).toEqual({ caseId, proceedingId });
		return new Response(null, { status: 204 });
	});
	const found = {
		...answers,
		"GET /cases/": { ...emptyPage, total: 1, items: [legalCase] },
		[`GET /courts/notices/${noticeId}`]: notice,
		[`PUT /courts/notices/${noticeId}/link`]: link,
	};
	await openScreen(`/publicacoes?id=${noticeId}`, found);
	fireEvent.click(
		await screen.findByRole("button", { name: "Vincular a um caso" }),
	);
	fireEvent.click(
		await screen.findByRole("button", { name: "Vincular a este caso" }),
	);
	await waitFor(() => expect(link).toHaveBeenCalledOnce());
	await closeScreen();

	await openScreen(`/casos/novo?publicacao=${noticeId}`, found);
	await screen.findByText("O processo já está no caso Divórcio de exemplo");
	expect(screen.queryByRole("button", { name: "Abrir caso" })).toBeNull();
});

test("caso da publicação cadastra o processo e vincula; repetir após falha não abre outro caso", async () => {
	const opened: CaseDetail = { ...legalCase, proceedings: [] };
	const create = vi.fn(() => Response.json(opened, { status: 201 }));
	const register = vi.fn(async (request: Request) => {
		expect(await request.json()).toEqual({
			cnjNumber: notice.cnjNumber,
			// O tribunal marcou segredo: o processo já nasce fechado para os agentes.
			sealed: true,
		});
		return Response.json(legalCase.proceedings[0], { status: 201 });
	});
	let online = false;
	const link = vi.fn(async (request: Request) => {
		expect(await request.json()).toEqual({ caseId, proceedingId });
		return online
			? new Response(null, { status: 204 })
			: Response.json(
					{ code: "internal", message: "O servidor não respondeu." },
					{ status: 500 },
				);
	});
	const router = await openScreen(`/casos/novo?publicacao=${noticeId}`, {
		...answers,
		"GET /cases/": emptyPage,
		"GET /clients/": emptyPage,
		"POST /clients/": { id: clientId, name: "Maria Exemplo" },
		[`GET /courts/notices/${noticeId}`]: notice,
		"POST /cases/": create,
		[`PATCH /cases/${caseId}`]: legalCase,
		[`POST /cases/${caseId}/proceedings`]: register,
		[`PUT /courts/notices/${noticeId}/link`]: link,
	});
	await screen.findByText("0000001-65.2026.8.13.0024");
	fireEvent.click(screen.getByRole("radio", { name: "É cliente novo" }));
	fireEvent.change(await screen.findByLabelText("Nome completo"), {
		target: { value: "Maria Exemplo" },
	});
	fireEvent.change(screen.getByLabelText("Título do caso"), {
		target: { value: "Divórcio de exemplo" },
	});
	fireEvent.click(screen.getByRole("combobox", { name: "Área" }));
	const family = await screen.findByRole("option", { name: "Família" });
	fireEvent.pointerDown(family);
	fireEvent.click(family);
	fireEvent.click(screen.getByRole("button", { name: "Abrir caso" }));
	await screen.findByText(/não será aberto outro caso/);

	online = true;
	fireEvent.click(screen.getByRole("button", { name: "Abrir caso" }));
	await waitFor(() =>
		expect(router.state.location.href).toBe(`/publicacoes?id=${noticeId}`),
	);
	expect(create).toHaveBeenCalledOnce();
	expect(register).toHaveBeenCalledOnce();
	expect(link).toHaveBeenCalledTimes(2);
});

test("documento novo aberto do caso já vem com o caso", async () => {
	await openScreen(`/casos/${caseId}?aba=documentos`, {
		...answers,
		"GET /cases/": emptyPage,
		"GET /clients/": emptyPage,
		"GET /documents/": emptyPage,
		"GET /documents/files": emptyPage,
		"GET /documents/templates": [],
		"GET /identity/oab-registrations": [],
	});
	fireEvent.click(
		await screen.findByRole("button", { name: "Novo documento" }),
	);
	await screen.findByRole("dialog");
	expect(screen.getByLabelText<HTMLInputElement>(/^Caso/).value).toBe(
		"Divórcio de exemplo",
	);
});

test("honorários do caso mostram o que vence hoje", async () => {
	const today = todayInOffice();
	const installments = vi.fn((request: Request) => {
		const query = new URL(request.url).searchParams;
		expect([query.get("from"), query.get("to")]).toEqual([today, today]);
		return { ...emptyPage, total: 1, items: [{ openCents: 12_345 }] };
	});
	await openScreen(`/casos/${caseId}`, {
		...answers,
		"GET /finance/agreements": {
			...emptyPage,
			total: 1,
			items: [
				{ id: noticeId, paidCents: 0, openCents: 99_900, overdueCents: 0 },
			],
		},
		"GET /finance/installments": installments,
	});
	const label = await screen.findByText("Vence hoje");
	expect(label.parentElement?.textContent).toContain("123,45");
});

test("só pergunta ao DataJud de processo que já foi consultado", async () => {
	const snapshot = vi.fn(() => ({
		found: false,
		checkedAt: "2027-01-04T12:00:00.000Z",
		sourceUpdatedAt: null,
	}));
	const datajud = {
		...answers,
		[`GET /courts/datajud/${proceedingId}`]: snapshot,
	};
	await openScreen(`/casos/${caseId}`, datajud);
	await screen.findByText("Andamentos ainda não conferidos no DataJud.");
	expect(snapshot).not.toHaveBeenCalled();
	await closeScreen();

	await openScreen(`/casos/${caseId}`, {
		...datajud,
		"GET /courts/sync": {
			...sync,
			targets: [
				{
					source: "datajud",
					kind: "proceeding",
					key: "00000016520268130024",
					lastSuccessAt: "2027-01-04T12:00:00.000Z",
				},
			],
		},
	});
	await screen.findByText(/O processo ainda não aparece lá/);
	expect(snapshot).toHaveBeenCalled();
});
