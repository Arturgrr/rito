import { fileURLToPath } from "node:url";
import { clientArchived, clientCreated } from "@rito/contracts";
import { createTestDatabase, type TestDatabase } from "@rito/db/testing";
import type { RequestContext } from "@rito/module-kit";
import {
	asAgent,
	createModuleTestApp,
	recordingJobQueue,
	silentLogger,
	testContext,
} from "@rito/module-kit/testing";
import { afterAll, beforeAll, expect, test } from "vitest";
import { casesModule } from "../../index.ts";
import type { ClientInput } from "./client-rules.ts";
import { type ClientUseCases, createClientUseCases } from "./index.ts";

const CPF = "123.456.789-09";
const CNPJ = "12.ABC.345/01DE-35";

let database: TestDatabase;
let useCases: ClientUseCases;
beforeAll(async () => {
	database = await createTestDatabase([
		{
			database: casesModule.database,
			migrationsFolder: fileURLToPath(
				new URL("../../../migrations", import.meta.url),
			),
		},
	]);
	useCases = createClientUseCases({ db: database.forModule("cases") });
});
afterAll(() => database?.close());

const person = (overrides: Partial<ClientInput> = {}): ClientInput => ({
	kind: "person",
	name: "Conceição Araújo",
	...overrides,
});

const appFor = (ctx: RequestContext) =>
	createModuleTestApp(
		casesModule.create({
			db: database.forModule("cases"),
			deps: {},
			env: {},
			jobs: recordingJobQueue(),
			logger: silentLogger,
		}).routes.clients,
		() => ctx,
	);

test("um escritório não vê nem altera cliente de outro, e pode ter o mesmo CPF", async () => {
	const a = testContext();
	const b = testContext();
	const created = await useCases.createClient.execute(
		a,
		person({ document: CPF }),
	);

	await expect(useCases.getClient.execute(b, created.id)).rejects.toMatchObject(
		{
			code: "not_found",
		},
	);
	await expect(
		useCases.getClientSummary.execute(b, created.id),
	).rejects.toMatchObject({
		code: "not_found",
	});
	await expect(
		useCases.updateClient.execute(b, created.id, { name: "Outro" }),
	).rejects.toMatchObject({ code: "not_found" });
	expect(await useCases.getClientSummaries.execute(b, [created.id])).toEqual(
		[],
	);
	expect(await useCases.searchClients.execute(b, "conceicao", 10)).toEqual([]);
	await expect(
		useCases.createClient.execute(b, person({ document: CPF })),
	).resolves.toMatchObject({ document: "12345678909" });
});

test("documento repetido no escritório é conflito, inclusive com dois cadastros ao mesmo tempo", async () => {
	const ctx = testContext();
	const attempts = await Promise.allSettled(
		[1, 2, 3].map(() =>
			useCases.createClient.execute(ctx, person({ document: CPF })),
		),
	);
	expect(attempts.filter((a) => a.status === "fulfilled")).toHaveLength(1);
	for (const attempt of attempts) {
		if (attempt.status === "rejected") {
			expect(attempt.reason).toMatchObject({ code: "conflict" });
		}
	}
	const other = await useCases.createClient.execute(ctx, person());
	await expect(
		useCases.updateClient.execute(ctx, other.id, { document: "12345678909" }),
	).rejects.toMatchObject({ code: "conflict" });
	// Sem documento não há conflito.
	await expect(
		useCases.createClient.execute(ctx, person()),
	).resolves.toBeDefined();
});

test("trocar o tipo do cliente confere de novo o documento já gravado", async () => {
	const ctx = testContext();
	const created = await useCases.createClient.execute(
		ctx,
		person({ document: CPF }),
	);
	await expect(
		useCases.updateClient.execute(ctx, created.id, { kind: "company" }),
	).rejects.toMatchObject({ code: "invalid_input" });
	await expect(
		useCases.updateClient.execute(ctx, created.id, {
			kind: "company",
			document: CNPJ,
		}),
	).resolves.toMatchObject({ kind: "company", document: "12ABC34501DE35" });
});

test("busca sem acento, em qualquer ordem, e por pedaço do documento", async () => {
	const ctx = testContext();
	const { id } = await useCases.createClient.execute(
		ctx,
		person({ document: CPF }),
	);
	const company = await useCases.createClient.execute(ctx, {
		kind: "company",
		name: "100% Pães Ltda.",
		document: CNPJ,
	});
	const found = async (query: string) =>
		(await useCases.searchClients.execute(ctx, query, 10)).map(
			(client) => client.id,
		);

	expect(await found("ARAUJO conceição")).toEqual([id]);
	expect(await found("456.789")).toEqual([id]);
	expect(await found("12.abc.345")).toEqual([company.id]);
	expect(await found("100% paes")).toEqual([company.id]);
	expect(await found("%")).toEqual([company.id]);
	expect(await found("Conceição Pereira")).toEqual([]);
	expect(await found("  ")).toEqual([]);
});

test("arquivar tira da lista de ativos sem apagar, e dá para voltar", async () => {
	const ctx = testContext();
	const { id } = await useCases.createClient.execute(ctx, person());
	const list = (archived: "active" | "archived") =>
		useCases.listClients.execute(ctx, { archived, page: 1, pageSize: 10 });

	await useCases.archiveClient.execute(ctx, id);
	await expect(useCases.archiveClient.execute(ctx, id)).rejects.toMatchObject({
		code: "conflict",
	});
	expect((await list("active")).total).toBe(0);
	expect((await list("archived")).items[0]).toMatchObject({
		id,
		archived: true,
	});
	// Caso antigo ainda precisa encontrar o cliente.
	expect(
		await useCases.searchClients.execute(ctx, "conceicao", 5),
	).toHaveLength(1);

	expect(
		(await useCases.unarchiveClient.execute(ctx, id)).archivedAt,
	).toBeNull();
	const events = (await database.pendingEvents("cases"))
		.filter((event) => event.tenantId === ctx.tenantId)
		.map((event) => event.name);
	expect(events).toContain(clientCreated.name);
	expect(events.filter((name) => name === clientArchived.name)).toHaveLength(1);
});

test("agente não executa nenhuma ação crítica nem lê a qualificação", async () => {
	const ctx = testContext();
	const agent = asAgent(ctx);
	const { id } = await useCases.createClient.execute(
		ctx,
		person({ document: CPF }),
	);
	const contact = await useCases.addClientContact.execute(ctx, id, {
		name: "Filha",
	});

	const forbidden = [
		() => useCases.createClient.execute(agent, person()),
		() => useCases.updateClient.execute(agent, id, { name: "Outro nome" }),
		() => useCases.archiveClient.execute(agent, id),
		() => useCases.unarchiveClient.execute(agent, id),
		() => useCases.addClientContact.execute(agent, id, { name: "Alguém" }),
		() =>
			useCases.updateClientContact.execute(agent, id, contact.id, {
				name: "Alguém",
			}),
		() => useCases.removeClientContact.execute(agent, id, contact.id),
		() => useCases.getClient.execute(agent, id),
		() =>
			useCases.listClients.execute(agent, {
				archived: "all",
				page: 1,
				pageSize: 10,
			}),
		() => useCases.getClientQualification.execute(agent, id),
	];
	for (const attempt of forbidden) {
		await expect(attempt()).rejects.toMatchObject({ code: "human_required" });
	}
	expect(await useCases.getClient.execute(ctx, id)).toMatchObject({
		name: "Conceição Araújo",
		contacts: [{ name: "Filha" }],
	});
});

test("agente recebe o documento oculto e não descobre o CPF por tentativa", async () => {
	const ctx = testContext();
	const agent = asAgent(ctx);
	const tools = casesModule.create({
		db: database.forModule("cases"),
		deps: {},
		env: {},
		jobs: recordingJobQueue(),
		logger: silentLogger,
	}).agentTools;
	const run = (name: string, input: unknown) =>
		tools.find((tool) => tool.name === name)?.run(agent, input);

	const { id } = await useCases.createClient.execute(
		ctx,
		person({
			name: "José Lima 12345678909",
			document: CPF,
			email: "jose@example.com",
			notes: "Dado reservado",
		}),
	);
	expect(await run("search_clients", { query: "123.456" })).toEqual({
		clients: [],
	});
	expect(await run("search_clients", { query: "12345" })).toEqual({
		clients: [],
	});
	const answers = JSON.stringify([
		await run("search_clients", { query: CPF }),
		await run("search_clients", { query: "jose" }),
		await run("get_client", { clientId: id }),
	]);
	expect(answers).toContain("***.456.789-**");
	expect(answers).toContain("estado civil");
	expect(answers).not.toMatch(/12345678909|jose@example|reservado/);
});

test("trilha diz qual cliente; CPF não vai para ela, para os eventos nem para a mensagem de erro", async () => {
	const ctx = testContext();
	const { id } = await useCases.createClient.execute(
		ctx,
		person({
			name: "Conceição Araújo 12345678909",
			document: CPF,
			address: "Rua Reservada, 10",
		}),
	);
	await useCases.updateClient.execute(ctx, id, { document: "529.982.247-25" });
	const contact = await useCases.addClientContact.execute(ctx, id, {
		name: "Rita",
	});
	await useCases.removeClientContact.execute(ctx, id, contact.id);
	const events = JSON.stringify(
		(await database.pendingEvents("cases")).filter(
			(event) => event.tenantId === ctx.tenantId,
		),
	);
	expect(events).toContain(
		"Cadastro do cliente Conceição Araújo [CPF/CNPJ oculto] alterado: CPF/CNPJ.",
	);
	expect(events).toContain("Contato removido do cliente Conceição Araújo");
	expect(events).not.toMatch(/12345678909|52998224725|Reservada|Rita/);

	// O PostgreSQL recusa o caractere nulo; o erro cru do Drizzle traria todos os valores.
	const error: unknown = await useCases.createClient
		.execute(ctx, person({ name: "Ana\0", document: CPF }))
		.catch((reason: unknown) => reason);
	expect(error).toBeInstanceOf(Error);
	expect(error).toMatchObject({ message: expect.stringContaining("22021") });
	expect(
		JSON.stringify(error, Object.getOwnPropertyNames(error)),
	).not.toContain("12345678909");
});

test("rotas: cadastra, lista com documento oculto, detalha e cuida dos contatos", async () => {
	const app = await appFor(testContext());
	const created = await app.inject({
		method: "POST",
		url: "/",
		payload: {
			kind: "person",
			name: " Conceição Araújo ",
			document: CPF,
			email: "",
			occupation: "professora",
		},
	});
	expect(created.statusCode).toBe(201);
	expect(created.json()).toMatchObject({
		name: "Conceição Araújo",
		document: "12345678909",
		email: null,
		contacts: [],
	});
	const { id } = created.json();

	const list = await app.inject("/?q=conceicao");
	expect(list.json()).toMatchObject({
		total: 1,
		items: [{ id, maskedDocument: "***.456.789-**" }],
	});
	expect(list.body).not.toContain("12345678909");

	const patched = await app.inject({
		method: "PATCH",
		url: `/${id}`,
		payload: { occupation: "", phone: "(31) 3333-0000" },
	});
	expect(patched.json()).toMatchObject({
		occupation: null,
		phone: "(31) 3333-0000",
		document: "12345678909",
	});

	const contact = await app.inject({
		method: "POST",
		url: `/${id}/contacts`,
		payload: { name: "Rita", relationship: "filha" },
	});
	expect(contact.statusCode).toBe(201);
	const contactUrl = `/${id}/contacts/${contact.json().id}`;
	const replaced = await app.inject({
		method: "PUT",
		url: contactUrl,
		payload: { name: "Rita Araújo" },
	});
	expect(replaced.json()).toMatchObject({
		name: "Rita Araújo",
		relationship: null,
	});
	expect(
		(await app.inject({ method: "DELETE", url: contactUrl })).statusCode,
	).toBe(204);
	expect(
		(await app.inject({ method: "POST", url: `/${id}/archive` })).statusCode,
	).toBe(200);
	expect((await app.inject("/")).json().total).toBe(0);
	expect(
		(await app.inject({ method: "POST", url: `/${id}/unarchive` })).json(),
	).toMatchObject({ archivedAt: null });
});

test("rotas: campo inválido e CPF errado devolvem 400 sem repetir o valor", async () => {
	const app = await appFor(testContext());
	const post = (payload: Record<string, unknown>) =>
		app.inject({ method: "POST", url: "/", payload });

	expect((await post({ kind: "person", name: "" })).statusCode).toBe(400);
	const wrong = await post({
		kind: "person",
		name: "Ana Souza",
		document: "123.456.789-00",
	});
	expect(wrong.statusCode).toBe(400);
	expect(wrong.json()).toMatchObject({
		code: "invalid_input",
		details: { fields: [{ path: "/document" }] },
	});
	expect(wrong.body).not.toMatch(/123\.?456/);
});
