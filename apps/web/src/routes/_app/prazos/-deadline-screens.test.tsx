// @vitest-environment jsdom
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, test } from "vitest";
import { closeScreen } from "../-test-browser.ts";
import { emptyPage, openScreen } from "../-test-screen.tsx";
import type { DeadlineDetail } from "./-queries.ts";

afterEach(closeScreen);

const id = "01a2ba14-990b-79d3-9333-b6861c1ecf20";
const result = {
	publishedOn: "2099-12-08",
	startsOn: "2099-12-09",
	dueOn: "2099-12-30",
	skipped: [],
	warnings: ["Contado em dias úteis. Confira qual vale."],
	officialCalendar: true,
	alternative: null,
};
const doubtful: DeadlineDetail = {
	id,
	version: 3,
	title: "Contestação",
	status: "proposed",
	dueOn: "2099-12-30",
	earliestOn: "2099-12-23",
	needsReading: false,
	basis: "calculated",
	cnjNumber: "00000016520268130024",
	courtCode: "TJMG",
	overdue: false,
	officialCalendar: true,
	alternative: {
		dueOn: "2099-12-23",
		counting: "calendar_days",
		recess: "runs",
	},
	excerpt: null,
	createdByUserId: null,
	createdByKind: "system",
	createdAt: "2099-12-07T12:00:00Z",
	confirmedAt: null,
	computedDueOn: "2099-12-30",
	caseId: null,
	caseTitle: null,
	noticeId: null,
	warnings: result.warnings,
	notes: null,
	closedAt: null,
	closingNote: null,
	history: [],
	related: [],
	calculation: {
		input: {
			courtCode: "TJMG",
			availableOn: "2099-12-07",
			publishedOn: null,
			days: 15,
			counting: "business_days",
			doubled: false,
			recess: null,
			locality: null,
		},
		result,
	},
};
const answers = {
	[`GET /deadlines/${id}`]: doubtful,
	"GET /deadlines/tasks": emptyPage,
	"GET /cases/": emptyPage,
	"POST /deadlines/calculate": { ...result, dueOn: "2099-12-23" },
};

test("alterar prazo com dúvida pergunta úteis ou corridos e só então manda a resposta", async () => {
	const sent: unknown[] = [];
	await openScreen(`/prazos?id=${id}`, {
		...answers,
		[`PATCH /deadlines/${id}`]: async (request: Request) => {
			sent.push(await request.json());
			return { ...doubtful, version: 4 };
		},
	});
	fireEvent.click(await screen.findByRole("button", { name: "Alterar" }));
	const choice = await screen.findByRole("radio", { name: "Corridos" });
	expect(choice.getAttribute("aria-checked")).toBe("false");
	expect(
		screen.getByRole("radio", { name: "Úteis" }).getAttribute("aria-checked"),
	).toBe("false");

	fireEvent.click(screen.getByRole("button", { name: /Salvar/ }));
	await screen.findByText("Escolha se os dias são úteis ou corridos.");
	expect(sent).toEqual([]);

	fireEvent.click(choice);
	await waitFor(() =>
		expect(screen.getByRole("button", { name: /Salvar/ }).textContent).toMatch(
			/23\/12\/2099/,
		),
	);
	fireEvent.click(screen.getByRole("button", { name: /Salvar/ }));
	await waitFor(() => expect(sent).toHaveLength(1));
	expect(sent[0]).toMatchObject({
		version: 3,
		countingConfirmed: true,
		calculation: { counting: "calendar_days" },
	});
	expect(sent[0]).not.toHaveProperty("title");
});

test("confirmar com duas datas possíveis exige escolher uma", async () => {
	await openScreen(`/prazos?id=${id}`, answers);
	fireEvent.click(
		await screen.findByRole("button", { name: "Confirmar prazo" }),
	);
	const early = await screen.findByRole("radio", { name: /23\/12\/2099/ });
	const confirm = screen.getByRole("button", { name: "Confirmar" });
	expect(confirm.hasAttribute("disabled")).toBe(true);
	fireEvent.click(early);
	expect(
		screen
			.getByRole("button", { name: "Confirmar para 23/12/2099" })
			.hasAttribute("disabled"),
	).toBe(false);
});
