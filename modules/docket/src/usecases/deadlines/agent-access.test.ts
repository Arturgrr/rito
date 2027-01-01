import { randomUUID } from "node:crypto";
import { asAgent } from "@rito/module-kit/testing";
import { sql } from "drizzle-orm";
import { describe, expect, test } from "vitest";
import {
	addCase,
	agentTools,
	api,
	calculation,
	closures,
	ctx,
	database,
	deadlines,
	deliver,
	eventNames,
	fakeCases,
	known,
	manual,
	noticeChange,
	PAGE,
	received,
	sealedIds,
	setupDeadlines,
	tasks,
	tool,
} from "../../testing/deadlines.ts";

setupDeadlines();

describe("agente de IA", () => {
	test("CPF e CNPJ não aparecem para o agente", async () => {
		const cpf = "000.000.001-91";
		const { first } = await received({
			caseId: addCase(),
			text: `Fulano, CPF ${cpf}, deve contestar em 15 (quinze) dias úteis.`,
		});
		await tasks.createTask.execute(ctx, {
			title: `Procurar CPF ${cpf}`,
			notes: cpf,
			dueOn: null,
			caseId: null,
			deadlineId: null,
		});
		await deadlines.updateDeadline.execute(ctx, first.id, {
			version: first.version,
			title: `Contestação de ${cpf}`,
			notes: cpf,
		});
		const agent = asAgent(ctx);
		const seen = JSON.stringify([
			await tool("get_deadline").run(agent, { id: first.id }),
			await tool("list_deadlines").run(agent, {}),
			await api.listPending(agent, { until: "2099-01-01" }),
			await deadlines.getDeadline.execute(agent, first.id),
			await tasks.listTasks.execute(agent, {}, PAGE),
		]);
		expect(seen).toContain("[CPF/CNPJ oculto]");
		expect(seen).not.toContain(cpf);
		expect(
			(await deadlines.getDeadline.execute(ctx, first.id)).excerpt,
		).toContain(cpf);
	});

	test("cada ação crítica é recusada", async () => {
		const agent = asAgent(ctx);
		const proposed = (await received()).first;
		const open = await deadlines.createDeadline.execute(ctx, manual);
		const task = await tasks.createTask.execute(ctx, {
			title: "Ligar para o cartório",
			notes: null,
			dueOn: null,
			caseId: null,
			deadlineId: null,
		});
		const closure = await closures.createCourtClosure.execute(ctx, {
			courtCode: "TJMG",
			locality: null,
			startsOn: "2027-06-01",
			endsOn: "2027-06-01",
			kind: "closed",
			reason: "Feriado de teste",
			source: null,
		});
		const { version } = open;
		const attempts: Record<string, () => Promise<unknown>> = {
			criar: () => deadlines.createDeadline.execute(agent, manual),
			confirmar: () =>
				deadlines.confirmDeadline.execute(agent, proposed.id, {
					version: proposed.version,
					dueOn: proposed.dueOn,
				}),
			alterar: () =>
				deadlines.updateDeadline.execute(agent, open.id, {
					version,
					dueOn: "2031-01-10",
				}),
			cumprir: () =>
				deadlines.completeDeadline.execute(agent, open.id, { version }),
			dispensar: () =>
				deadlines.dismissDeadline.execute(agent, open.id, {
					version,
					reason: "não precisa",
				}),
			reabrir: () =>
				deadlines.reopenDeadline.execute(agent, open.id, { version }),
			"alterar tarefa": () =>
				tasks.updateTask.execute(agent, task.id, {
					version: 1,
					title: "Outra coisa",
				}),
			"concluir tarefa": () => tasks.completeTask.execute(agent, task.id, 1),
			"reabrir tarefa": () => tasks.reopenTask.execute(agent, task.id, 1),
			"apagar tarefa": () => tasks.deleteTask.execute(agent, task.id),
			"cadastrar feriado": () =>
				closures.createCourtClosure.execute(agent, {
					courtCode: "TJMG",
					locality: null,
					startsOn: "2027-06-02",
					endsOn: "2027-06-02",
					kind: "closed",
					reason: "Feriado inventado",
					source: null,
				}),
			"apagar feriado": () =>
				closures.deleteCourtClosure.execute(agent, closure.id),
		};
		for (const [name, attempt] of Object.entries(attempts)) {
			await expect(attempt(), name).rejects.toMatchObject({
				code: "human_required",
			});
		}
		expect(await deadlines.getDeadline.execute(ctx, open.id)).toMatchObject({
			status: "open",
			version,
		});
	});

	test("o PostgreSQL também recusa, mesmo sem passar pelo serviço", async () => {
		const open = await deadlines.createDeadline.execute(ctx, manual);
		const db = database.forModule("docket");
		const agent = asAgent(ctx);
		const snapshot = () =>
			database.asOwner(
				`select d.*, (select count(*) from docket.deadline_history h where h.deadline_id = d.id) as entries
				   from docket.deadlines d where d.id = $1`,
				[open.id],
			);
		const before = await snapshot();
		// Recusa com erro ou sem achar a linha: o que importa é nada mudar.
		const refused = async (statement: ReturnType<typeof sql>) => {
			await db.run(agent, ({ tx }) => tx.execute(statement)).catch(() => {});
			expect(await snapshot()).toEqual(before);
		};
		await refused(
			sql`update docket.deadlines set status = 'dismissed' where id = ${open.id}`,
		);
		await refused(
			sql`delete from docket.deadline_history where deadline_id = ${open.id}`,
		);
		await refused(sql`delete from docket.deadlines where id = ${open.id}`);
		// Proposta presa a uma publicação esconderia a do Rito. Só a parte com a publicação é recusada.
		const propose = (noticeId: string | null) =>
			db.run(agent, ({ tx }) =>
				tx.execute(
					sql`insert into docket.deadlines (id, tenant_id, title, due_on, status, created_by_kind, notice_id, warnings, version)
						values (${randomUUID()}, ${ctx.tenantId}, 'x', '2027-06-01', 'proposed', 'agent', ${noticeId}, '[]', 1)`,
				),
			);
		await expect(propose(randomUUID())).rejects.toThrow();
		await propose(null);
		// Proposta que já nasce "sem dúvida" esconderia a data mais cedo.
		await expect(
			db.run(agent, ({ tx }) =>
				tx.execute(
					sql`insert into docket.deadlines (id, tenant_id, title, due_on, status, created_by_kind, date_settled, warnings, version)
						values (${randomUUID()}, ${ctx.tenantId}, 'x', '2027-06-01', 'proposed', 'agent', true, '[]', 1)`,
				),
			),
		).rejects.toThrow();
		await expect(
			db.run(agent, ({ tx }) =>
				tx.execute(
					sql`insert into docket.court_closures (id, tenant_id, court_code, starts_on, ends_on, kind, reason, created_by_user_id)
						values (${randomUUID()}, ${ctx.tenantId}, 'TJMG', '2027-06-01', '2027-06-01', 'closed', 'x', ${randomUUID()})`,
				),
			),
		).rejects.toThrow();
	});

	test("nem o sistema abre um prazo sem o nome de uma pessoa", async () => {
		const { first } = await received();
		await expect(
			database.asOwner(
				"update docket.deadlines set status = 'open' where id = $1",
				[first.id],
			),
		).rejects.toThrow("deadlines_human_confirmation");
	});

	test("só existem ferramentas de leitura e rascunho", () => {
		expect(agentTools.map((item) => [item.name, item.effect])).toEqual([
			["list_deadlines", "read"],
			["get_deadline", "read"],
			["calculate_deadline", "read"],
			["propose_deadline", "draft"],
			["add_task", "draft"],
		]);
	});

	test("propõe prazo com a conta, sempre à espera de uma pessoa", async () => {
		const caseId = addCase();
		const result = await tool("propose_deadline").run(asAgent(ctx), {
			caseId,
			title: "Contestação",
			justification: "A decisão deu quinze dias úteis.",
			calculation,
		});
		expect(result).toMatchObject({
			status: "proposed",
			needsHumanConfirmation: true,
			dueOn: "2027-03-23",
		});
		const [view] = (await deadlines.listDeadlines.execute(ctx, {}, PAGE)).items;
		expect(view).toMatchObject({ createdByKind: "agent", confirmedAt: null });
		expect(view?.warnings.join(" ")).toContain("Proposto por um agente de IA");
		expect(
			await tool("get_deadline").run(asAgent(ctx), { id: view?.id }),
		).toMatchObject({ calculation: { startsOn: "2027-03-03" } });
		expect(await eventNames()).toEqual(["deadlines.deadline_proposed"]);
	});

	test("tarefa do agente fica marcada", async () => {
		await tool("add_task").run(asAgent(ctx), { title: "Pedir documentos" });
		const { items } = await tasks.listTasks.execute(ctx, {}, PAGE);
		expect(items).toMatchObject([{ createdByKind: "agent", status: "open" }]);
	});

	test("prazo e tarefa de caso sigiloso somem", async () => {
		const cnjNumber = "50000006120278130024";
		const caseId = addCase({ sealed: true, cnjNumber });
		const { first } = await received({ cnjNumber });
		expect(first.caseId).toBe(caseId);
		await tasks.createTask.execute(ctx, {
			title: "Tarefa sigilosa",
			notes: null,
			dueOn: null,
			caseId: null,
			deadlineId: first.id,
		});
		const agent = asAgent(ctx);
		expect((await deadlines.listDeadlines.execute(agent, {}, PAGE)).total).toBe(
			0,
		);
		expect((await tasks.listTasks.execute(agent, {}, PAGE)).total).toBe(0);
		expect(await api.listByCase(agent, caseId)).toEqual([]);
		expect(await api.listPending(agent, { until: "2099-01-01" })).toEqual([]);
		await expect(
			deadlines.getDeadline.execute(agent, first.id),
		).rejects.toMatchObject({
			code: "not_found",
		});
		for (const input of [
			{ title: "Espiar", caseId },
			{ title: "Espiar", deadlineId: first.id },
		]) {
			await expect(tool("add_task").run(agent, input)).rejects.toMatchObject({
				code: "not_found",
			});
		}
		await expect(
			tool("propose_deadline").run(agent, {
				caseId,
				title: "Espiar",
				justification: "teste de sigilo",
				dueOn: "2030-01-10",
			}),
		).rejects.toMatchObject({ code: "not_found" });
		expect((await deadlines.listDeadlines.execute(ctx, {}, PAGE)).total).toBe(
			1,
		);
	});

	test("se os casos falharem, o agente não vê nada por engano", async () => {
		await received({ caseId: addCase({ sealed: true }) });
		fakeCases.down = true;
		await expect(
			deadlines.listDeadlines.execute(asAgent(ctx), {}, PAGE),
		).rejects.toThrow();
		expect((await deadlines.listDeadlines.execute(ctx, {}, PAGE)).total).toBe(
			1,
		);
	});

	test("publicação secreta: o agente só lê se o processo está marcado como sigiloso e foi liberado", async () => {
		const cnjNumber = "50000000940278130024";
		const caseId = addCase({ cnjNumber });
		const { payload, first } = await received({ cnjNumber, secret: true });
		const agent = asAgent(ctx);
		await tasks.createTask.execute(ctx, {
			title: "Separar provas",
			notes: null,
			dueOn: null,
			caseId: null,
			deadlineId: first.id,
		});
		const hidden = {
			title: "Publicação com conteúdo reservado",
			dueOn: "2027-03-23",
			caseId: null,
			caseTitle: null,
			excerpt: null,
			noticeId: null,
		};
		// O caso ainda não está marcado como sigiloso, então ninguém o liberou sabendo disso.
		expect(
			(await deadlines.listDeadlines.execute(agent, {}, PAGE)).items,
		).toMatchObject([hidden]);
		expect(await deadlines.getDeadline.execute(agent, first.id)).toMatchObject({
			...hidden,
			calculation: null,
			related: [],
		});
		expect(
			(await deadlines.listDeadlines.execute(agent, { caseId }, PAGE)).total,
		).toBe(0);
		expect(await api.listByCase(agent, caseId)).toEqual([]);
		expect((await tasks.listTasks.execute(agent, {}, PAGE)).total).toBe(0);
		// Evento sem o sinal não abre o que já era secreto.
		await noticeChange(payload, "rectified");
		expect(
			(await deadlines.listDeadlines.execute(agent, {}, PAGE)).items,
		).toMatchObject([hidden]);

		const item = known.get(caseId);
		if (!item) throw new Error("caso sumiu");
		const proceedings = item.proceedings.map((one) => ({
			...one,
			sealed: true,
		}));
		known.set(caseId, { ...item, proceedings });
		sealedIds.add(caseId);
		expect((await deadlines.listDeadlines.execute(agent, {}, PAGE)).total).toBe(
			0,
		);
		// Uma pessoa liberou o caso sigiloso.
		sealedIds.delete(caseId);
		const seen = await deadlines.getDeadline.execute(agent, first.id);
		expect(seen).toMatchObject({ caseId, title: first.title });
		expect(seen.excerpt).toContain("15 (quinze) dias úteis");
		expect((await tasks.listTasks.execute(agent, {}, PAGE)).total).toBe(1);
	});

	test("sinal de segredo que chega depois também fecha, inclusive prazo criado por pessoa", async () => {
		const cnjNumber = "50000000950278130024";
		const caseId = addCase({ cnjNumber });
		const { payload, first } = await received({ cnjNumber });
		const mine = await deadlines.createDeadline.execute(ctx, {
			...manual,
			noticeId: payload.noticeId,
		});
		const agent = asAgent(ctx);
		const titles = async () =>
			(await deadlines.listDeadlines.execute(agent, {}, PAGE)).items.map(
				(item) => item.title,
			);
		expect(await titles()).toEqual([first.title, mine.title]);
		await deliver("follow-notice-link", {
			noticeId: payload.noticeId,
			caseId,
			proceedingId: null,
			chosenByPerson: true,
			secret: true,
		});
		expect(new Set(await titles())).toEqual(
			new Set(["Publicação com conteúdo reservado"]),
		);
		// Publicação que o Rito ainda não conhece: fechada até saber.
		const early = await deadlines.createDeadline.execute(ctx, {
			...manual,
			caseId,
			noticeId: randomUUID(),
		});
		expect((await deadlines.getDeadline.execute(agent, early.id)).title).toBe(
			"Publicação com conteúdo reservado",
		);
	});

	test("processo que saiu do caso: o agente deixa de ler antes mesmo do aviso chegar", async () => {
		const cnjNumber = "50000000960278130024";
		const caseId = addCase({ cnjNumber });
		const { first } = await received({ cnjNumber });
		const agent = asAgent(ctx);
		expect((await deadlines.getDeadline.execute(agent, first.id)).title).toBe(
			first.title,
		);
		const item = known.get(caseId);
		if (!item) throw new Error("caso sumiu");
		known.set(caseId, { ...item, proceedings: [] });
		addCase({ cnjNumber, sealed: true });
		expect(await deadlines.getDeadline.execute(agent, first.id)).toMatchObject({
			title: "Publicação com conteúdo reservado",
			excerpt: null,
			caseId: null,
		});
	});

	test("publicação sem caso: o agente vê a data, não o conteúdo", async () => {
		const { first } = await received({ cnjNumber: "50000006220278130024" });
		await tasks.createTask.execute(ctx, {
			title: "Ler o processo de Fulana",
			notes: null,
			dueOn: null,
			caseId: null,
			deadlineId: first.id,
		});
		const agent = asAgent(ctx);
		const seen = await deadlines.getDeadline.execute(agent, first.id);
		expect(seen).toMatchObject({
			dueOn: "2027-03-23",
			title: "Publicação com conteúdo reservado",
			excerpt: null,
			noticeId: null,
			calculation: null,
		});
		expect(JSON.stringify(seen)).not.toContain("quinze");
		expect((await tasks.listTasks.execute(agent, {}, PAGE)).total).toBe(0);
	});
});
