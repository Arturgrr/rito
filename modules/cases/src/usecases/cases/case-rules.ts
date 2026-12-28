import {
	AppError,
	hideTaxIds,
	notFound,
	type RequestContext,
} from "@rito/module-kit";
import type {
	CaseRecord,
	CaseRepository,
	LoadedCase,
	NewCase,
} from "../../repositories/case-repository.ts";
import type { GetClientSummariesUseCase } from "../clients/getClientSummaries-usecase.ts";
import { normalize, shortLabel } from "../text.ts";

export type CaseInput = Pick<
	NewCase,
	"title" | "area" | "opposingParty" | "description" | "urgencyNotes"
> & {
	/** Encerrar e reabrir têm ação própria; as outras situações a pessoa troca à vontade. */
	status?: Exclude<CaseRecord["status"], "closed">;
	clientIds?: string[];
};

export async function requireCase(
	cases: CaseRepository,
	id: string,
): Promise<LoadedCase> {
	const found = await cases.findById(id);
	if (!found) throw notFound("Caso");
	return found;
}

export async function lockCase(
	cases: CaseRepository,
	id: string,
): Promise<CaseRecord> {
	const row = await cases.lock(id);
	if (!row) throw notFound("Caso");
	return row;
}

export async function assertClientsUsable(
	ctx: RequestContext,
	getClientSummaries: GetClientSummariesUseCase,
	ids: readonly string[],
) {
	if (ids.length === 0) return;
	const found = await getClientSummaries.execute(ctx, ids);
	if (ids.some((id) => !found.some((client) => client.id === id))) {
		throw invalidClients("Cliente não encontrado.");
	}
	if (found.some((client) => client.archived)) {
		throw invalidClients(
			"Este cliente está arquivado. Tire do arquivo antes de usar no caso.",
		);
	}
}

function invalidClients(message: string): AppError {
	return new AppError("invalid_input", message, {
		fields: [{ path: "/clientIds", message }],
	});
}

/** Título do caso para a trilha. */
export const caseLabel = (title: string) => `"${shortLabel(title)}"`;

export const searchableCase = (
	title: string,
	opposingParty: string | null | undefined,
) => normalize(hideTaxIds(`${title} ${opposingParty ?? ""}`));
