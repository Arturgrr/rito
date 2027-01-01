import type {
	CaseSummary,
	CasesApi,
	ClientsApi,
	IdentityApi,
} from "@rito/contracts";
import {
	AppError,
	type Logger,
	notFound,
	type RequestContext,
} from "@rito/module-kit";
import type { FieldName, FieldSources } from "./fields.ts";

export interface DocumentsDeps {
	cases: CasesApi;
	clients: ClientsApi;
	identity: IdentityApi;
}

export interface DocumentLinks {
	caseId: string | null;
	clientId: string | null;
	proceedingId: string | null;
	oabRegistrationId: string | null;
}

/**
 * Confere pelos contratos antes de gravar: não há chave estrangeira entre módulos. Com `current`, só o que
 * mudou: um cliente que saiu do caso não pode impedir a pessoa de corrigir o título.
 */
export async function assertLinks(
	deps: DocumentsDeps,
	ctx: RequestContext,
	links: DocumentLinks,
	current?: DocumentLinks,
): Promise<void> {
	const changed = (...keys: (keyof DocumentLinks)[]) =>
		keys.some((key) => links[key] !== (current?.[key] ?? null));
	const checkClient = changed("caseId", "clientId") && links.clientId;
	const checkProceeding =
		changed("caseId", "proceedingId") && links.proceedingId;
	const [legalCase] = await Promise.all([
		links.caseId && (changed("caseId") || checkClient || checkProceeding)
			? deps.cases.require(ctx, links.caseId)
			: null,
		links.clientId && changed("clientId")
			? deps.clients.require(ctx, links.clientId)
			: null,
	]);
	if (legalCase && checkClient && !legalCase.clientIds.includes(checkClient)) {
		throw new AppError(
			"unprocessable",
			"Este cliente não faz parte do caso escolhido.",
		);
	}
	if (
		checkProceeding &&
		!legalCase?.proceedings.some(({ id }) => id === checkProceeding)
	) {
		throw new AppError(
			"unprocessable",
			"Este processo não faz parte do caso escolhido.",
		);
	}
	if (links.oabRegistrationId && changed("oabRegistrationId")) {
		const registrations = await deps.identity.listOabRegistrations(ctx);
		if (!registrations.some(({ id }) => id === links.oabRegistrationId)) {
			throw notFound("OAB");
		}
	}
}

export interface LinkNames {
	caseTitle: string | null;
	clientName: string | null;
}

/** Nomes para uma página da lista, em uma consulta por módulo. Cadastro fora do ar não derruba a lista. */
export async function withLinkNames<
	T extends Pick<DocumentLinks, "caseId" | "clientId">,
>(
	deps: DocumentsDeps,
	ctx: RequestContext,
	logger: Logger,
	items: readonly T[],
): Promise<(T & LinkNames)[]> {
	const load = async (
		source: string,
		ids: (string | null)[],
		read: (ids: string[]) => Promise<[string, string][]>,
	) => {
		const wanted = [...new Set(ids.filter((id) => id !== null))];
		if (wanted.length === 0) return new Map<string, string>();
		try {
			return new Map(await read(wanted));
		} catch (error) {
			logger.error({ err: error, source }, "link names lookup failed");
			return new Map<string, string>();
		}
	};
	const [titles, names] = await Promise.all([
		load(
			"cases",
			items.map(({ caseId }) => caseId),
			async (ids) =>
				(await deps.cases.getByIds(ctx, ids)).map((item) => [
					item.id,
					item.title,
				]),
		),
		load(
			"clients",
			items.map(({ clientId }) => clientId),
			async (ids) =>
				(await deps.clients.getByIds(ctx, ids)).map((item) => [
					item.id,
					item.name,
				]),
		),
	]);
	return items.map((item) => ({
		...item,
		caseTitle: titles.get(item.caseId ?? "") ?? null,
		clientName: names.get(item.clientId ?? "") ?? null,
	}));
}

/**
 * Busca só o que os campos do texto pedem. Quando há mais de uma opção (dois clientes, dois processos,
 * duas OABs), não escolhe por conta própria: o campo fica pendente com o motivo. Cadastro fora do ar também
 * vira campo pendente: a pessoa ainda lê e baixa o rascunho.
 */
export async function loadFieldSources(
	deps: DocumentsDeps,
	ctx: RequestContext,
	document: DocumentLinks & { createdByUserId: string },
	fields: readonly FieldName[],
	{ now, logger }: { now: Date; logger: Logger },
): Promise<FieldSources> {
	const attempt = async <T>(
		source: string,
		work: () => Promise<T>,
	): Promise<T | string> => {
		try {
			return await work();
		} catch (error) {
			logger.error({ err: error, source }, "document field lookup failed");
			return "Não foi possível consultar agora. Tente de novo em instantes.";
		}
	};
	const needs = (prefix: string) =>
		fields.some((field) => field.startsWith(prefix));
	const legalCase =
		needs("cliente.") || needs("caso.") || needs("processo.")
			? await attempt("cases", () => findCase(deps, ctx, document.caseId))
			: "";
	const [client, lawyer, office] = await Promise.all([
		needs("cliente.")
			? attempt("clients", () => findClient(deps, ctx, document, legalCase))
			: "",
		needs("advogado.")
			? attempt("identity", () => findLawyer(deps, ctx, document))
			: "",
		needs("escritorio.")
			? attempt("identity", () => deps.identity.getTenant(ctx))
			: "",
	]);
	return {
		case: legalCase,
		client,
		lawyer,
		proceeding: findProceeding(legalCase, document.proceedingId),
		office,
		now,
	};
}

async function findCase(
	deps: DocumentsDeps,
	ctx: RequestContext,
	caseId: string | null,
): Promise<CaseSummary | string> {
	if (!caseId) return "O documento não está ligado a um caso.";
	const [found] = await deps.cases.getByIds(ctx, [caseId]);
	return found ?? "O caso do documento não foi encontrado.";
}

async function findClient(
	deps: DocumentsDeps,
	ctx: RequestContext,
	document: DocumentLinks,
	legalCase: CaseSummary | string,
): Promise<FieldSources["client"]> {
	if (!document.clientId && document.caseId && typeof legalCase === "string") {
		return legalCase;
	}
	const candidates = document.clientId
		? [document.clientId]
		: typeof legalCase === "string"
			? []
			: legalCase.clientIds;
	const [clientId, ...others] = candidates;
	if (!clientId) return "O documento não está ligado a um cliente.";
	if (others.length > 0) {
		return "O caso tem mais de um cliente. Escolha qual é o do documento.";
	}
	try {
		return await deps.clients.getQualification(ctx, clientId);
	} catch (error) {
		if (error instanceof AppError && error.code === "not_found") {
			return "O cliente do documento não foi encontrado.";
		}
		throw error;
	}
}

function findProceeding(
	legalCase: CaseSummary | string,
	proceedingId: string | null,
): FieldSources["proceeding"] {
	if (typeof legalCase === "string") return legalCase;
	const { proceedings } = legalCase;
	if (proceedingId) {
		return (
			proceedings.find(({ id }) => id === proceedingId) ??
			"O processo do documento não está mais neste caso."
		);
	}
	const [only, ...others] = proceedings;
	if (!only) return "O caso não tem processo cadastrado.";
	return others.length > 0
		? "O caso tem mais de um processo. Escolha qual é o do documento."
		: only;
}

async function findLawyer(
	deps: DocumentsDeps,
	ctx: RequestContext,
	document: DocumentLinks & { createdByUserId: string },
): Promise<FieldSources["lawyer"]> {
	const registrations = await deps.identity.listOabRegistrations(ctx);
	if (document.oabRegistrationId) {
		return (
			registrations.find(({ id }) => id === document.oabRegistrationId) ??
			"A OAB escolhida não está mais cadastrada."
		);
	}
	const own = registrations.filter(
		({ userId }) => userId === document.createdByUserId,
	);
	const candidates = own.length > 0 ? own : registrations;
	const [only, ...others] = candidates;
	if (!only) return "Nenhuma OAB cadastrada no escritório.";
	return others.length > 0
		? "Há mais de uma OAB cadastrada. Escolha quem assina."
		: only;
}
