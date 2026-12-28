import type {
	CaseSummary,
	CasesApi,
	ClientsApi,
	IdentityApi,
} from "@rito/contracts";
import { AppError, notFound, type RequestContext } from "@rito/module-kit";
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

/** Confere pelos contratos antes de gravar: não há chave estrangeira entre módulos. */
export async function assertLinks(
	deps: DocumentsDeps,
	ctx: RequestContext,
	links: DocumentLinks,
): Promise<void> {
	const [legalCase] = await Promise.all([
		links.caseId ? deps.cases.require(ctx, links.caseId) : null,
		links.clientId ? deps.clients.require(ctx, links.clientId) : null,
	]);
	if (
		legalCase &&
		links.clientId &&
		!legalCase.clientIds.includes(links.clientId)
	) {
		throw new AppError(
			"unprocessable",
			"Este cliente não faz parte do caso escolhido.",
		);
	}
	if (
		links.proceedingId &&
		!legalCase?.proceedings.some(({ id }) => id === links.proceedingId)
	) {
		throw new AppError(
			"unprocessable",
			"Este processo não faz parte do caso escolhido.",
		);
	}
	if (links.oabRegistrationId) {
		const registrations = await deps.identity.listOabRegistrations(ctx);
		if (!registrations.some(({ id }) => id === links.oabRegistrationId)) {
			throw notFound("OAB");
		}
	}
}

/**
 * Busca só o que os campos do texto pedem. Quando há mais de uma opção (dois clientes, dois processos,
 * duas OABs), não escolhe por conta própria: o campo fica pendente com o motivo.
 */
export async function loadFieldSources(
	deps: DocumentsDeps,
	ctx: RequestContext,
	document: DocumentLinks & { createdByUserId: string },
	fields: readonly FieldName[],
	now: Date,
): Promise<FieldSources> {
	const needs = (prefix: string) =>
		fields.some((field) => field.startsWith(prefix));
	const legalCase =
		needs("cliente.") || needs("caso.") || needs("processo.")
			? await findCase(deps, ctx, document.caseId)
			: "";
	const [client, lawyer, office] = await Promise.all([
		needs("cliente.") ? findClient(deps, ctx, document, legalCase) : "",
		needs("advogado.") ? findLawyer(deps, ctx, document) : "",
		needs("escritorio.") ? deps.identity.getTenant(ctx) : null,
	]);
	return {
		case: legalCase,
		client,
		lawyer,
		proceeding: findProceeding(legalCase, document.proceedingId),
		officeName: office?.name ?? "",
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
