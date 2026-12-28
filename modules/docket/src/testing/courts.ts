import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import type {
	CaseSummary,
	CasesApi,
	IdentityApi,
	Movement,
	OabRegistration,
	ProceedingSummary,
} from "@rito/contracts";
import { createTestDatabase, type TestDatabase } from "@rito/db/testing";
import {
	AppError,
	addDays,
	type RequestContext,
	systemContext,
	weekday,
} from "@rito/module-kit";
import {
	recordingJobQueue,
	silentLogger,
	testContext,
} from "@rito/module-kit/testing";
import { courtSubscriptions } from "../events/court-subscriptions.ts";
import { courtsRoutes } from "../http/routes/courts.ts";
import { docketModule } from "../index.ts";
import { courtSyncJobs } from "../jobs/court-sync-jobs.ts";
import { courtTools } from "../mcp/court-tools.ts";
import { DatajudProvider } from "../providers/datajud-provider.ts";
import { DjenProvider } from "../providers/djen-provider.ts";
import { createCourtUseCases } from "../usecases/court-sync/index.ts";
import type { PublicationDate } from "../usecases/notices/prepareNotices-usecase.ts";

export const START = "2026-06-15T15:00:00.000Z";
export const TODAY = "2026-06-15";
export const CNJ = "00000010020268130001";
export const OTHER_CNJ = "00000020020265030002";

export const courtsMigration = {
	database: docketModule.database,
	migrationsFolder: fileURLToPath(new URL("../../migrations", import.meta.url)),
};

/** O tempo só anda quando alguém espera ou o teste manda. */
export function fakeClock(start = START) {
	let now = Date.parse(start);
	return {
		now: () => new Date(now),
		async sleep(ms: number) {
			now += ms;
		},
		advanceHours(hours: number) {
			now += hours * 3_600_000;
		},
	};
}

let nextId = 900_000_000;

/** Mesmo formato da resposta real, medido em 27/12/2026. Todos os dados são inventados. */
export function djenItem(overrides: Record<string, unknown> = {}) {
	nextId += 1;
	return {
		id: nextId,
		data_disponibilizacao: TODAY,
		siglaTribunal: "TJMG",
		tipoComunicacao: "Intimação",
		nomeOrgao: "1ª Vara Cível da Comarca de Exemplo",
		idOrgao: 1,
		texto: `<html><head><style>p{color:red}</style></head><body><p>Fica a parte intimada para manifesta&ccedil;&atilde;o no prazo de 15 dias. Documento ${nextId}.</p></body></html>`,
		numero_processo: CNJ,
		meio: "D",
		link: null,
		tipoDocumento: "Despacho",
		nomeClasse: "PROCEDIMENTO COMUM CíVEL",
		codigoClasse: "7",
		numeroComunicacao: 1,
		ativo: true,
		hash: `hash${nextId}`,
		status: "P",
		motivo_cancelamento: null,
		data_cancelamento: null,
		datadisponibilizacao: "15/06/2026",
		dataenvio: "12/06/2026",
		meiocompleto: "Diário de Justiça Eletrônico Nacional",
		numeroprocessocommascara: "0000001-00.2026.8.13.0001",
		destinatarios: [
			{ comunicacao_id: nextId, nome: "PARTE DE EXEMPLO", polo: "A" },
		],
		destinatarioadvogados: [djenLawyer("MARIA DE TESTE", "12345", "MG")],
		...overrides,
	};
}
export type DjenItem = ReturnType<typeof djenItem>;

export const djenLawyer = (
	nome: string,
	numero_oab: string,
	uf_oab: string,
) => ({
	id: 1,
	comunicacao_id: 1,
	advogado_id: 1,
	advogado: { id: 1, nome, numero_oab, uf_oab },
});

export const jsonResponse = (body: unknown, init?: ResponseInit) =>
	new Response(JSON.stringify(body), init);

export interface RecordedCall {
	url: URL;
	at: number;
	init: RequestInit | undefined;
}

/**
 * Imita o DJEN medido ao vivo: ignora zero à esquerda no número da OAB, pagina e devolve em `count` um valor
 * que não serve de total (o tamanho da página, ou o teto de 10000).
 */
export function fakeCourts(clock: { now(): Date }) {
	const state = {
		items: [] as unknown[],
		calls: [] as RecordedCall[],
		/** Máximo que o servidor aceita por página, peça quanto pedir. */
		pageLimit: 100,
		/** O DJEN pode ignorar a letra da OAB do mesmo jeito que ignora o zero. */
		ignoresOabLetter: false,
		cappedCount: false,
		/** Devolva uma resposta para trocar a normal. */
		intercept: (_call: RecordedCall, _index: number): Response | null => null,
		datajud: (): Response => jsonResponse(datajudResponse([])),
	};
	const fetchFake: typeof fetch = async (target, init) => {
		const url = new URL(String(target));
		const call = { url, at: clock.now().getTime(), init };
		state.calls.push(call);
		const replaced = state.intercept(call, state.calls.length);
		if (replaced) return replaced;
		if (url.hostname === "api-publica.datajud.cnj.jus.br") {
			return state.datajud();
		}
		if (url.hostname !== "comunicaapi.pje.jus.br") {
			throw new Error(`teste tentou acessar ${url.hostname}`);
		}
		const query = url.searchParams;
		const from = query.get("dataDisponibilizacaoInicio") ?? "";
		const to = query.get("dataDisponibilizacaoFim") ?? "";
		const found = state.items.filter((raw) => {
			const item = raw as DjenItem;
			const day = String(item.data_disponibilizacao);
			// Registro sem data legível aparece sempre, como faria um tribunal com defeito.
			if (/^\d{4}-\d{2}-\d{2}$/.test(day) && (day < from || day > to)) {
				return false;
			}
			const cnj = query.get("numeroProcesso");
			if (cnj) return item.numero_processo === cnj;
			const sameOab = (number: string) =>
				number
					.replace(/^0+/, "")
					.replace(state.ignoresOabLetter ? /\D/g : /$^/, "");
			return item.destinatarioadvogados.some(
				({ advogado }) =>
					sameOab(advogado.numero_oab) ===
						sameOab(query.get("numeroOab") ?? "") &&
					advogado.uf_oab === query.get("ufOab"),
			);
		});
		const size = Math.min(Number(query.get("itensPorPagina")), state.pageLimit);
		const page = Number(query.get("pagina"));
		const items = found.slice((page - 1) * size, page * size);
		return jsonResponse({
			status: "success",
			message: "Sucesso",
			count: state.cappedCount && items.length === size ? 10_000 : items.length,
			items,
		});
	};
	return { state, fetch: fetchFake };
}

export const datajudResponse = (
	sources: unknown[],
	overrides: Record<string, unknown> = {},
) => ({
	took: 5,
	timed_out: false,
	_shards: { total: 6, successful: 6, skipped: 0, failed: 0 },
	hits: { hits: sources.map((_source) => ({ _source })) },
	...overrides,
});

export async function createWorld(options: { datajudKey?: string } = {}) {
	const database = await createTestDatabase([courtsMigration]);
	return { database, ...createOffice(database, options) };
}

/** Um escritório com os outros módulos de mentira. Vários podem dividir o mesmo banco. */
export function createOffice(
	database: TestDatabase,
	options: { datajudKey?: string } = {},
) {
	const ctx = testContext();
	const system = systemContext(ctx.tenantId, "test");
	const clock = fakeClock();
	const courts = fakeCourts(clock);
	const jobs = recordingJobQueue();
	const oabs: OabRegistration[] = [];
	const allCases: CaseSummary[] = [];
	const movements: Movement[] = [];
	const broken = {
		cases: false,
		deadlines: false,
		sealing: false,
		identity: false,
	};
	/** Processos fechados por pedido do tribunal, na ordem dos pedidos. */
	const sealedByCourt: string[] = [];
	/** Casos sigilosos que uma pessoa liberou para agentes. */
	const released = new Set<string>();

	const visibleCases = (caller: RequestContext) => {
		if (broken.cases) throw new Error("cases fora do ar");
		if (caller.tenantId !== ctx.tenantId) return [];
		return allCases.filter(
			(row) =>
				caller.actor.kind !== "agent" ||
				released.has(row.id) ||
				!row.proceedings.some((proceeding) => proceeding.sealed),
		);
	};
	const proceedingsOf = (caller: RequestContext) =>
		visibleCases(caller).flatMap((row) => row.proceedings);

	const identity: IdentityApi = {
		listActiveTenants: async () => [{ id: ctx.tenantId, name: "Teste" }],
		getTenant: async () => ({ id: ctx.tenantId, name: "Teste" }),
		listMembers: async () => [],
		async listOabRegistrations() {
			if (broken.identity) throw new Error("identity fora do ar");
			return oabs;
		},
	};
	const cases: CasesApi = {
		getByIds: async (caller, ids) =>
			visibleCases(caller).filter((row) => ids.includes(row.id)),
		async require(caller, id) {
			const found = visibleCases(caller).find((row) => row.id === id);
			if (!found) throw new AppError("not_found", "Caso não encontrado(a).");
			return found;
		},
		search: async () => [],
		listByClient: async () => [],
		findProceedingByCnj: async (caller, cnj) =>
			proceedingsOf(caller).find((row) => row.cnjNumber === cnj) ?? null,
		listMonitoredProceedings: async (caller) =>
			proceedingsOf(caller).filter((row) => row.monitored),
		async markProceedingSealed(caller, id) {
			if (broken.sealing) throw new Error("fechamento fora do ar");
			if (caller.actor.kind !== "system") throw new Error("só rotina fecha");
			const proceeding = proceedingsOf(caller).find((row) => row.id === id);
			if (!proceeding)
				throw new AppError("not_found", "Processo não encontrado.");
			proceeding.sealed = true;
			released.delete(proceeding.caseId);
			sealedByCourt.push(id);
		},
		async appendMovements(_caller, input) {
			const known = new Set(movements.map((row) => row.externalId));
			const fresh = input.movements.filter((row) => !known.has(row.externalId));
			movements.push(...fresh);
			return { added: fresh.length };
		},
	};
	const publicationDate: PublicationDate = {
		async execute(_caller, { availableOn }) {
			if (broken.deadlines) throw new Error("deadlines fora do ar");
			let day = addDays(availableOn, 1);
			while (weekday(day) === 0 || weekday(day) === 6) day = addDays(day, 1);
			return { publishedOn: day, warnings: [] };
		},
	};

	const external = { fetch: courts.fetch, clock };
	const useCases = createCourtUseCases({
		db: database.forModule("docket"),
		identity,
		cases,
		publicationDate,
		djen: new DjenProvider(external),
		datajud: options.datajudKey
			? new DatajudProvider({ ...external, apiKey: options.datajudKey })
			: null,
		jobs,
		clock,
		logger: silentLogger,
	});
	const routes = courtsRoutes(useCases);
	const agentTools = courtTools(useCases);
	const courtJobs = courtSyncJobs(useCases);
	const subscriptions = courtSubscriptions(useCases);

	async function runJob(name: string, payload: unknown = {}) {
		const job = courtJobs.find((candidate) => candidate.name === name);
		if (!job) throw new Error(`rotina ${name} não existe`);
		await job.run(system, payload);
	}

	return {
		ctx,
		clock,
		courts: courts.state,
		jobs,
		useCases,
		routes,
		agentTools,
		movements,
		broken,
		sealedByCourt,
		released,
		oabs,
		cases: allCases,
		addOab(number = "12345", lawyerName = "Maria de Teste") {
			oabs.push({
				id: randomUUID(),
				userId: randomUUID(),
				lawyerName,
				number,
				state: "MG",
			});
		},
		addCase(
			proceeding: Partial<ProceedingSummary> = {},
		): CaseSummary & { proceedings: [ProceedingSummary] } {
			const caseId = randomUUID();
			const created = {
				id: caseId,
				title: "Caso de teste",
				area: "civil" as const,
				status: "active" as const,
				clientIds: [],
				proceedings: [
					{
						id: randomUUID(),
						caseId,
						cnjNumber: CNJ,
						courtCode: "TJMG",
						sealed: false,
						monitored: true,
						...proceeding,
					},
				] as [ProceedingSummary],
			};
			allCases.push(created);
			return created;
		},
		runJob,
		/** Agenda e executa tudo que entrou na fila, como o servidor faz. */
		async sync(options: { force?: boolean } = {}) {
			jobs.jobs.length = 0;
			await runJob("schedule-sync", options);
			for (const queued of jobs.jobs.splice(0)) {
				await runJob(queued.job, queued.payload);
			}
		},
		/** Entrega o aviso de processo cadastrado ou que mudou de caso. */
		async announceProceeding(caseId: string, proceeding: ProceedingSummary) {
			const name = "cases.proceeding_registered";
			const subscription = subscriptions.find(
				({ event }) => event.name === name,
			);
			await subscription?.handle(system, {
				id: randomUUID(),
				name,
				tenantId: ctx.tenantId,
				occurredAt: clock.now().toISOString(),
				actor: ctx.actor,
				payload: {
					proceedingId: proceeding.id,
					caseId,
					cnjNumber: proceeding.cnjNumber,
					courtCode: proceeding.courtCode,
				},
			});
		},
		tool(name: string) {
			const tool = agentTools.find((row) => row.name === name);
			if (!tool) throw new Error(`ferramenta ${name} não existe`);
			return tool;
		},
		async events(name: string) {
			const events = await database.pendingEvents("docket");
			return events.filter(
				(event) => event.name === name && event.tenantId === ctx.tenantId,
			);
		},
		rows: (table: string) =>
			database.asOwner<Record<string, unknown>>(
				`select * from docket.${table} where tenant_id = $1 order by id`,
				[ctx.tenantId],
			),
	};
}
export type Office = ReturnType<typeof createOffice>;
