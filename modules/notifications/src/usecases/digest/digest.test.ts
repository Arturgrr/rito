import { beforeEach, expect, test } from "vitest";
import {
	appointment,
	deadline,
	expectNothingRevealing,
	SECRET_TITLE,
	syncOk,
} from "../../testing/fixtures.ts";
import { type Office, useOffices } from "../../testing/office.ts";

const { createOffice } = useOffices();
let office: Office;
beforeEach(() => {
	office = createOffice();
});

test("sem OAB cadastrada, o resumo pede o cadastro em vez de falar em falha", async () => {
	office.state.oabs = [];
	office.state.sync = [
		{
			source: "djen",
			status: "never_ran",
			lastSuccessAt: null,
			detail: "Nada para consultar: cadastre a OAB ou um processo.",
		},
	];
	await office.runJob("send-daily-digest");
	const [mail] = office.mails;
	expect(mail?.subject).toBe(
		"Resumo de 28/12/2026 (segunda-feira): cadastre sua OAB",
	);
	expect(mail?.text).toContain(
		"Nenhuma OAB cadastrada: o Rito não está procurando suas publicações.",
	);
	expect(mail?.text).not.toContain("nenhuma vez");

	const failing = createOffice();
	failing.state.oabs = [];
	failing.state.sync = [{ ...syncOk(), status: "failing" }];
	await failing.runJob("send-daily-digest");
	expect(failing.mails[0]?.subject).toContain(
		"cadastre sua OAB, falha em consulta a tribunal",
	);
	const waiting = createOffice();
	waiting.state.sync = [
		{ ...syncOk(), status: "never_ran", lastSuccessAt: null },
	];
	await waiting.runJob("send-daily-digest");
	expect(waiting.mails[0]?.subject).toContain("tribunal ainda não consultado");
	expect(waiting.mails[0]?.subject).not.toContain("falha");
});

test("resumo da manhã: conteúdo, uma vez por dia e só com dados mínimos", async () => {
	const overdue = deadline("2026-12-23");
	office.state.deadlines = [
		overdue,
		deadline("2026-12-28"),
		deadline("2026-12-30", {
			status: "proposed",
			warnings: ["sem calendário"],
		}),
		deadline("2027-01-04"),
		deadline("2027-01-05"),
	];
	office.state.appointments = [
		appointment("2026-12-29T17:00:00Z"),
		appointment("2026-12-30T17:00:00Z"),
	];
	office.state.notices = Array.from({ length: 3 }, () => ({
		id: crypto.randomUUID(),
		courtCode: "TJMG",
		cnjNumber: "00000012320248130024",
		caseId: null,
		availableOn: "2026-12-24",
		publishedOn: "2026-12-28",
		kind: "Intimação",
		handled: false,
		excerpt: SECRET_TITLE,
	}));
	office.state.sync = [
		{
			source: "djen",
			status: "failing",
			lastSuccessAt: "2026-12-26T10:15:00Z",
			detail: "ECONNRESET",
		},
		{
			source: "datajud",
			status: "never_ran",
			lastSuccessAt: null,
			detail: null,
		},
	];
	await office.runJob("send-daily-digest");
	office.advance(20);
	await office.runJob("send-daily-digest");
	expect(office.mails).toHaveLength(1);
	const [mail] = office.mails;
	expect(mail?.subject).toBe(
		"Resumo de 28/12/2026 (segunda-feira): 1 prazo vencido, 1 para hoje, falha em consulta a tribunal",
	);
	const text = mail?.text ?? "";
	const inOrder = [
		"CONSULTAS AOS TRIBUNAIS COM PROBLEMA",
		"Não consegui consultar o DJEN desde 26/12/2026 (sábado) às 07:15",
		"PRAZOS VENCIDOS",
		"23/12/2026",
		`https://rito.example.com/prazos?id=${overdue.id}`,
		"VENCEM HOJE",
		"28/12/2026",
		"VENCEM NOS PRÓXIMOS 7 DIAS",
		"30/12/2026 (quarta-feira): ainda não conferido, há um alerta sobre a data",
		"04/01/2027",
		"3 publicações esperando leitura",
		"Audiência em 29/12/2026 (terça-feira) às 14:00",
	];
	let at = -1;
	for (const part of inOrder) {
		const found = text.indexOf(part, at + 1);
		expect(found, part).toBeGreaterThan(at);
		at = found;
	}
	expect(text).not.toContain("05/01/2027");
	expect(text).not.toContain("30/12/2026 (quarta-feira) às");
	expect(text).not.toContain("DataJud");
	expect(text).not.toContain("ECONNRESET");
	expectNothingRevealing(JSON.stringify(mail));

	office.advance(24 * 60);
	await office.runJob("send-daily-digest");
	expect(office.mails).toHaveLength(2);
});

test("resumo: fonte fora do ar nunca aparece como nada a fazer", async () => {
	for (const name of ["deadlines", "courts", "agenda"]) {
		office.state.down.add(name);
	}
	await office.runJob("send-daily-digest");
	const text = office.mails[0]?.text ?? "";
	expect(text).toContain("Não consegui carregar os prazos agora");
	expect(text).toContain("Não consegui carregar as publicações agora");
	expect(text).toContain("Não consegui carregar a agenda agora");
	expect(text).toContain("Não consegui verificar se as consultas");
	expect(text).not.toContain("Nenhum");
});

test("resumo vazio sai em dia de semana e não no fim de semana", async () => {
	await office.runJob("send-daily-digest");
	expect(office.mails[0]?.text).toContain("Nenhum prazo vencido");
	const saturday = createOffice("2027-01-02T10:00:00Z");
	await saturday.runJob("send-daily-digest");
	expect(saturday.mails).toEqual([]);
	const sunday = createOffice("2027-01-03T10:00:00Z");
	sunday.state.deadlines = [deadline("2027-01-04")];
	await sunday.runJob("send-daily-digest");
	expect(sunday.mails).toHaveLength(1);
});

test("no fim de semana, não conseguir conferir a OAB também é notícia", async () => {
	const saturday = createOffice("2027-01-02T10:00:00Z");
	Object.defineProperty(saturday.state, "oabs", {
		get: () => {
			throw new Error("identity fora do ar");
		},
	});
	await saturday.runJob("send-daily-digest");
	expect(saturday.mails[0]?.subject).toContain("não conferi sua OAB");
	expect(saturday.mails[0]?.text).toContain(
		"Não consegui verificar se sua OAB está cadastrada",
	);
	expect(saturday.mails[0]?.text).toContain("entre as que consegui consultar");
});

test("resumo separa o que venceu do que pode ter vencido e do que é só para ler", async () => {
	const proposed = { status: "proposed" } as const;
	office.state.deadlines = [
		deadline("2027-01-22", { ...proposed, earliestOn: "2026-12-21" }),
		deadline("2027-01-25", { ...proposed, earliestOn: "2026-12-28" }),
		deadline("2027-01-26", { ...proposed, earliestOn: "2026-12-30" }),
		deadline("2026-12-20", { ...proposed, needsReading: true }),
	];
	await office.runJob("send-daily-digest");
	const [mail] = office.mails;
	expect(mail?.subject).toBe(
		"Resumo de 28/12/2026 (segunda-feira): 1 prazo que pode ter vencido, 1 para hoje",
	);
	const text = mail?.text ?? "";
	const inOrder = [
		"PRAZOS QUE PODEM TER VENCIDO",
		"Prazo pode ter vencido em 21/12/2026 (ou vence em 22/01/2027): ainda não conferido.",
		"VENCEM HOJE",
		"Prazo pode vencer hoje, 28/12/2026 (ou em 25/01/2027)",
		"VENCEM NOS PRÓXIMOS 7 DIAS",
		"Prazo pode vencer já em 30/12/2026 (ou em 26/01/2027)",
		"PUBLICAÇÕES PARA LER",
		"Data provisória: 20/12/2026",
	].map((part) => text.indexOf(part));
	expect(inOrder).not.toContain(-1);
	expect(inOrder).toEqual(inOrder.toSorted((a, b) => a - b));
	expect(text).not.toContain("PRAZOS VENCIDOS");
	expectNothingRevealing(JSON.stringify(mail));
});
