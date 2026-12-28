import { AppError, notFound } from "@rito/module-kit";
import type {
	CaseRecord,
	CaseRepository,
} from "../../repositories/case-repository.ts";
import type {
	NewProceeding,
	ProceedingRecord,
	ProceedingRepository,
} from "../../repositories/proceeding-repository.ts";

export type ProceedingDetails = Pick<
	NewProceeding,
	"instance" | "proceedingClass" | "courtUnit" | "sealed"
>;

export async function requireProceeding(
	proceedings: ProceedingRepository,
	id: string,
): Promise<ProceedingRecord> {
	const row = await proceedings.findById(id);
	if (!row) throw notFound("Processo");
	return row;
}

export async function lockProceeding(
	proceedings: ProceedingRepository,
	id: string,
	strength?: "no key update" | "update",
): Promise<ProceedingRecord> {
	const row = await proceedings.lock(id, strength);
	if (!row) throw notFound("Processo");
	return row;
}

export function assertAcceptsProceeding(parent: CaseRecord) {
	if (parent.status !== "closed") return;
	throw new AppError(
		"conflict",
		"Este caso está encerrado. Reabra o caso para incluir o processo.",
	);
}

export async function receiveProceeding(
	cases: CaseRepository,
	parent: CaseRecord,
	proceeding: ProceedingRecord,
) {
	if (parent.status === "prospect") {
		// Processo distribuído: deixou de ser só uma consulta.
		await cases.update(parent.id, { status: "active" });
	}
	if (proceeding.sealed) await cancelRelease(cases, parent);
}

/** Liberação dada antes não vale para um segredo novo: a pessoa precisa liberar de novo. */
export async function cancelRelease(cases: CaseRepository, parent: CaseRecord) {
	if (parent.agentAccess !== "released") return;
	await cases.update(parent.id, { agentAccess: "default" });
}

/**
 * O caso que perdeu um processo em segredo continua escondido: as anotações dele podem falar do segredo.
 * Para mostrar aos agentes, a pessoa libera.
 */
export async function keepHiddenWithout(
	cases: CaseRepository,
	parent: CaseRecord,
	proceeding: ProceedingRecord,
) {
	if (!proceeding.sealed || parent.agentAccess !== "default") return;
	await cases.update(parent.id, { agentAccess: "blocked" });
}
