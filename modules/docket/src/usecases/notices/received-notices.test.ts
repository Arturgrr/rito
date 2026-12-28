import { createModuleTestApp } from "@rito/module-kit/testing";
import { afterAll, beforeAll, beforeEach, expect, test } from "vitest";
import {
	createOffice,
	createWorld,
	djenItem,
	djenLawyer,
	type Office,
	OTHER_CNJ,
	TODAY,
} from "../../testing/courts.ts";

let database: Awaited<ReturnType<typeof createWorld>>["database"];
let office: Office;
beforeAll(async () => {
	({ database } = await createWorld());
});
beforeEach(() => {
	office = createOffice(database);
});
afterAll(() => database?.close());

test("a mesma comunicação por duas OABs e pelo processo vira uma publicação e um aviso", async () => {
	office.addOab();
	office.addOab("54321", "João de Teste");
	office.addCase();
	office.courts.items = [
		djenItem({
			destinatarioadvogados: [
				djenLawyer("MARIA DE TESTE", "12345", "MG"),
				djenLawyer("JOAO DE TESTE", "054321", "MG"),
			],
		}),
	];
	await office.runJob("schedule-sync");
	await Promise.all(
		office.jobs.jobs.map(({ job, payload }) => office.runJob(job, payload)),
	);
	expect(await office.rows("notices")).toHaveLength(1);
	expect(await office.events("courts.notice_received")).toHaveLength(1);
});

test("cópia igual do mesmo dia junta; texto igual em outro dia é republicação e avisa", async () => {
	office.addCase();
	const act = {
		texto: "Intimação da sentença.",
		link: "https://tribunal.example/doc/1",
	};
	office.courts.items = [
		djenItem({ ...act, data_disponibilizacao: "2026-06-08" }),
		djenItem({ ...act, data_disponibilizacao: "2026-06-08" }),
		djenItem({ ...act, data_disponibilizacao: "2026-06-12" }),
		// Mesmo texto genérico, outro documento: não é cópia.
		djenItem({
			...act,
			link: "https://tribunal.example/doc/2",
			data_disponibilizacao: "2026-06-12",
		}),
	];
	await office.sync();
	const [first, again, other, ...rest] = await office.rows("notices");
	expect(rest).toEqual([]);
	expect(await office.rows("notice_communications")).toHaveLength(4);
	expect(first?.republication_of).toBeNull();
	expect(again?.republication_of).toBe(first?.id);
	expect(other?.republication_of).toBe(first?.id);
	expect(await office.events("courts.notice_received")).toHaveLength(3);
});

test("retificação e cancelamento aparecem e devolvem a publicação para não tratada", async () => {
	office.addCase();
	const item = djenItem();
	office.courts.items = [item];
	await office.sync();
	const [before] = await office.rows("notices");
	await database.asOwner(
		"update docket.notices set handled_at = now(), handled_by = $2 where id = $1",
		[before?.id, crypto.randomUUID()],
	);

	item.texto = "Prazo corrigido para 5 dias.";
	office.clock.advanceHours(13);
	await office.sync();
	const [rectified] = await office.rows("notices");
	expect(rectified).toMatchObject({
		text: "Prazo corrigido para 5 dias.",
		handled_at: null,
		version: 2,
	});

	Object.assign(item, {
		ativo: false,
		data_cancelamento: "2026-06-16",
		motivo_cancelamento: "Publicada por engano",
	});
	office.clock.advanceHours(13);
	await office.sync();
	const [cancelled] = await office.rows("notices");
	expect(cancelled).toMatchObject({ status: "cancelled", version: 3 });
	const history = await office.rows("notice_history");
	expect(history.map((row) => row.action)).toEqual(["rectified", "cancelled"]);
	expect(history[0]?.previous).toMatchObject({
		text: expect.stringContaining("no prazo de 15 dias"),
	});
	expect(await office.events("courts.notice_received")).toHaveLength(1);

	Object.assign(item, { ativo: true, data_cancelamento: null });
	office.clock.advanceHours(13);
	await office.sync();
	const changes = await office.events("courts.notice_changed");
	expect(changes.map(({ payload }) => payload)).toMatchObject([
		{
			noticeId: before?.id,
			change: "rectified",
			reason: null,
			text: "Prazo corrigido para 5 dias.",
		},
		{ change: "cancelled", reason: "Publicada por engano" },
		{ change: "reactivated", availableOn: TODAY },
	]);
});

test("retificada e cancelada de uma vez sai num aviso só, com os dados novos", async () => {
	office.addCase();
	const item = djenItem();
	office.courts.items = [item];
	await office.sync();
	Object.assign(item, { ativo: false, texto: "Texto novo." });
	office.clock.advanceHours(13);
	await office.sync();
	const changes = await office.events("courts.notice_changed");
	expect(changes.map(({ payload }) => payload)).toMatchObject([
		{ change: "cancelled", text: "Texto novo." },
	]);
});

test("publicação que já chega cancelada aparece, mas só avisa se for reativada", async () => {
	office.addCase();
	const item = djenItem({ ativo: false });
	office.courts.items = [item];
	await office.sync();
	expect((await office.rows("notices"))[0]?.status).toBe("cancelled");
	expect(await office.events("courts.notice_received")).toHaveLength(0);
	item.ativo = true;
	office.clock.advanceHours(13);
	await office.sync();
	expect((await office.rows("notices"))[0]?.status).toBe("active");
	expect(await office.events("courts.notice_received")).toHaveLength(1);
	expect(await office.events("courts.notice_changed")).toHaveLength(0);
});

test("processo cadastrado depois recebe as publicações que já tinham chegado", async () => {
	office.addOab();
	office.courts.items = [djenItem()];
	await office.sync();
	expect((await office.rows("notices"))[0]?.case_id).toBeNull();

	const created = office.addCase({ monitored: false });
	await office.announceProceeding(created.id, created.proceedings[0]);
	expect((await office.rows("notices"))[0]).toMatchObject({
		case_id: created.id,
		proceeding_id: created.proceedings[0].id,
	});
	expect(office.jobs.jobs.at(-1)).toMatchObject({ job: "schedule-sync" });
});

test("processo que muda de caso leva as publicações, menos as que alguém vinculou a outro lugar", async () => {
	const before = office.addCase();
	const elsewhere = office.addCase({ cnjNumber: OTHER_CNJ });
	office.courts.items = [djenItem(), djenItem()];
	await office.sync();
	const [automatic, manual] = await office.rows("notices");
	await database.asOwner(
		"update docket.notices set case_id = $2, proceeding_id = null, linked_by = $3 where id = $1",
		[manual?.id, elsewhere.id, crypto.randomUUID()],
	);

	const after = office.addCase({ cnjNumber: "00000090020268130009" });
	const [proceeding] = before.proceedings.splice(0);
	if (!proceeding) throw new Error("sem processo");
	proceeding.caseId = after.id;
	after.proceedings.push(proceeding);
	await office.announceProceeding(after.id, proceeding);
	// Aviso antigo, entregue de novo fora de ordem: vale onde o processo está agora.
	await office.announceProceeding(before.id, proceeding);

	const rows = await office.rows("notices");
	const caseOf = (id: unknown) => rows.find((row) => row.id === id)?.case_id;
	expect(caseOf(automatic?.id)).toBe(after.id);
	expect(caseOf(manual?.id)).toBe(elsewhere.id);
});

test("módulos vizinhos fora do ar não fazem perder publicação", async () => {
	office.addOab();
	office.courts.items = [djenItem({ data_disponibilizacao: "2026-06-12" })];
	office.broken.cases = true;
	office.broken.deadlines = true;
	await expect(office.runJob("schedule-sync")).rejects.toThrow("cases");
	for (const { job, payload } of office.jobs.jobs) {
		await office.runJob(job, payload);
	}
	const [event] = await office.events("courts.notice_received");
	expect(event?.payload).toMatchObject({
		publishedOn: "2026-06-15",
		caseId: null,
	});
	const [notice] = await office.rows("notices");
	expect(notice?.date_warnings).toEqual([
		expect.stringContaining("sem o calendário do tribunal"),
	]);

	office.broken.cases = false;
	const created = office.addCase();
	await office.runJob("schedule-sync");
	expect((await office.rows("notices"))[0]?.case_id).toBe(created.id);
});

test("um escritório não vê publicação nem consulta de outro", async () => {
	office.addCase();
	office.courts.items = [djenItem()];
	await office.sync();
	const neighbour = createOffice(database);
	expect(
		await neighbour.useCases.listUnhandledNotices.execute(neighbour.ctx, 10),
	).toEqual([]);
	expect(
		await neighbour.useCases.listSourceStatuses.execute(neighbour.ctx),
	).toMatchObject([
		{ source: "djen", status: "never_ran" },
		{ source: "datajud", status: "never_ran" },
	]);
	// A mesma comunicação pode existir nos dois.
	neighbour.addCase();
	neighbour.courts.items = office.courts.items;
	await neighbour.sync();
	expect(await neighbour.rows("notices")).toHaveLength(1);
	expect(await office.rows("notices")).toHaveLength(1);
});

test("texto genérico igual no mesmo dia só é cópia se documento, órgão e link também forem", async () => {
	office.addCase();
	const act = { texto: "Vista às partes." };
	office.courts.items = [
		djenItem(act),
		djenItem({ ...act, tipoDocumento: "Sentença" }),
		djenItem({ ...act, nomeOrgao: "2ª Vara Cível da Comarca de Exemplo" }),
		djenItem({ ...act, link: "https://tribunal.example/doc/1" }),
		djenItem(act),
	];
	await office.sync();
	expect(await office.rows("notices")).toHaveLength(4);
	expect(await office.events("courts.notice_received")).toHaveLength(4);
});

test("cópia que chega depois de tratada devolve a publicação para não tratada", async () => {
	office.addCase();
	const act = { texto: "Vista às partes." };
	office.courts.items = [djenItem(act)];
	await office.sync();
	await database.asOwner(
		"update docket.notices set handled_at = now(), handled_by = $2 where tenant_id = $1",
		[office.ctx.tenantId, crypto.randomUUID()],
	);
	office.courts.items.push(djenItem(act));
	office.clock.advanceHours(13);
	await office.sync();
	expect(await office.rows("notices")).toMatchObject([
		{ handled_at: null, version: 2 },
	]);
	expect(await office.rows("notice_history")).toMatchObject([
		{ action: "copy_received" },
	]);
	expect(await office.events("courts.notice_received")).toHaveLength(1);
	const changed = await office.events("courts.notice_changed");
	expect(changed.map(({ payload }) => payload)).toEqual([
		expect.objectContaining({
			change: "rectified",
			reason: expect.stringContaining("outra cópia"),
		}),
	]);
});

test("tribunal que troca o número do processo desfaz o vínculo feito por pessoa", async () => {
	const first = office.addCase();
	const item = djenItem();
	office.courts.items = [item];
	await office.sync();
	await database.asOwner(
		"update docket.notices set linked_by = $2 where tenant_id = $1",
		[office.ctx.tenantId, crypto.randomUUID()],
	);
	office.oabs.length = 0;
	office.addOab();
	item.numero_processo = OTHER_CNJ;
	office.clock.advanceHours(13);
	await office.sync();
	expect((await office.rows("notices"))[0]).toMatchObject({
		cnj_number: OTHER_CNJ,
		case_id: null,
		proceeding_id: null,
		linked_by: null,
	});
	const history = await office.rows("notice_history");
	expect(history.map((row) => row.action)).toEqual(["rectified", "unlinked"]);
	const [linked] = await office.events("courts.notice_linked");
	expect(linked?.payload).toMatchObject({
		caseId: null,
		proceedingId: null,
		chosenByPerson: false,
	});
	expect(first.id).toBeTruthy();
});

test("ligar tarde, sozinho, avisa os outros módulos uma vez", async () => {
	office.addOab();
	office.courts.items = [djenItem()];
	await office.sync();
	const created = office.addCase();
	await office.announceProceeding(created.id, created.proceedings[0]);
	await office.runJob("schedule-sync");
	const [notice] = await office.rows("notices");
	const events = await office.events("courts.notice_linked");
	expect(events.map(({ payload }) => payload)).toEqual([
		{
			noticeId: notice?.id,
			caseId: created.id,
			proceedingId: created.proceedings[0].id,
			chosenByPerson: false,
			secret: false,
		},
	]);
});

test("cancelada que alguém tratou e o tribunal alterou volta com aviso", async () => {
	office.addCase();
	const item = djenItem({ ativo: false });
	office.courts.items = [item];
	await office.sync();
	expect(await office.events("courts.notice_received")).toEqual([]);
	await database.asOwner(
		"update docket.notices set handled_at = now(), handled_by = $2 where tenant_id = $1",
		[office.ctx.tenantId, crypto.randomUUID()],
	);
	item.texto = "Texto alterado pelo tribunal.";
	office.clock.advanceHours(13);
	await office.sync();
	expect(await office.rows("notices")).toMatchObject([
		{ handled_at: null, status: "cancelled" },
	]);
	const [changed, ...rest] = await office.events("courts.notice_changed");
	expect(rest).toEqual([]);
	expect(changed?.payload).toMatchObject({ change: "cancelled" });
});

test("escolha de uma pessoa deixa de valer se o número do processo muda, mesmo sem mudar o caso", async () => {
	office.addOab();
	const item = djenItem();
	office.courts.items = [item];
	await office.sync();
	// A pessoa decidiu "sem caso".
	const app = await createModuleTestApp(office.routes, () => office.ctx);
	const [notice] = await office.rows("notices");
	await app.inject({
		method: "PUT",
		url: `/notices/${notice?.id}/link`,
		payload: { caseId: null },
	});
	item.numero_processo = OTHER_CNJ;
	office.clock.advanceHours(7);
	await office.sync();
	const events = await office.events("courts.notice_linked");
	expect(events.map(({ payload }) => payload)).toMatchObject([
		{ caseId: null, chosenByPerson: true },
		{ caseId: null, chosenByPerson: false },
	]);
	// O processo do número novo, cadastrado depois, já pode ser vinculado sozinho.
	const created = office.addCase({ cnjNumber: OTHER_CNJ });
	await office.runJob("schedule-sync");
	expect((await office.rows("notices"))[0]?.case_id).toBe(created.id);
});

test("segredo aparece nos avisos, inclusive quando só uma cópia posterior o traz", async () => {
	office.addCase();
	const act = { texto: "Vista às partes." };
	office.courts.items = [djenItem(act)];
	await office.sync();
	const secrets = async (name: string) =>
		(await office.events(name)).map(
			({ payload }) => (payload as { secret: boolean }).secret,
		);
	expect(await secrets("courts.notice_received")).toEqual([false]);

	const copy = {
		...act,
		destinatarios: [{ comunicacao_id: 1, nome: "SIGILO", polo: "A" }],
	};
	office.courts.items.push(djenItem(copy));
	office.clock.advanceHours(13);
	await office.sync();
	expect(await secrets("courts.notice_changed")).toEqual([true]);

	// Outra cópia em segredo não é novidade.
	office.courts.items.push(djenItem(copy));
	office.clock.advanceHours(13);
	await office.sync();
	expect(await secrets("courts.notice_changed")).toEqual([true]);

	const other = djenItem({ texto: "Segredo de Justiça. Outro ato." });
	office.courts.items.push(other);
	office.clock.advanceHours(13);
	await office.sync();
	expect(await secrets("courts.notice_received")).toEqual([false, true]);
	other.texto = "Segredo de Justiça. Outro ato, retificado.";
	office.clock.advanceHours(13);
	await office.sync();
	expect(await secrets("courts.notice_changed")).toEqual([true, true]);
});

test("vínculo avisa que a publicação é secreta", async () => {
	office.addOab();
	office.courts.items = [djenItem({ texto: "Segredo de Justiça. Ato." })];
	await office.sync();
	office.addCase();
	await office.runJob("schedule-sync");
	const [linked] = await office.events("courts.notice_linked");
	expect(linked?.payload).toMatchObject({
		secret: true,
		chosenByPerson: false,
	});
});
