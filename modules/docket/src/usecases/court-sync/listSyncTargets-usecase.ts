import type { CasesApi, IdentityApi, ProceedingSummary } from "@rito/contracts";
import { type RequestContext, systemContext } from "@rito/module-kit";
import type { SyncCursorRecord } from "../../repositories/sync-cursor-repository.ts";
import { datajudIndex } from "./court-codes.ts";
import { oabKey } from "./oab.ts";

export type SyncTarget = Pick<
	SyncCursorRecord,
	| "source"
	| "targetKind"
	| "targetKey"
	| "lawyerName"
	| "proceedingId"
	| "courtCode"
>;

export interface ExpectedTargets {
	targets: SyncTarget[];
	proceedings: readonly ProceedingSummary[];
	/** O que não deu para listar. Sem a lista, os alvos desse tipo ficam como estão. */
	unknown: Set<SyncTarget["targetKind"]>;
	error: unknown;
}

/** O que está cadastrado para consultar: as OABs e os processos monitorados. */
export class ListSyncTargetsUseCase {
	readonly #identity: IdentityApi;
	readonly #cases: CasesApi;
	readonly #datajudEnabled: boolean;

	constructor(deps: {
		identity: IdentityApi;
		cases: CasesApi;
		datajudEnabled: boolean;
	}) {
		this.#identity = deps.identity;
		this.#cases = deps.cases;
		this.#datajudEnabled = deps.datajudEnabled;
	}

	/** Sempre como rotina: caso oculto para agente também precisa ser consultado e contar na situação. */
	async execute({
		tenantId,
	}: Pick<RequestContext, "tenantId">): Promise<ExpectedTargets> {
		const ctx = systemContext(tenantId, "courts.targets");
		const [oabs, proceedings] = await Promise.allSettled([
			this.#identity.listOabRegistrations(ctx),
			this.#cases.listMonitoredProceedings(ctx),
		]);
		const result: ExpectedTargets = {
			targets: [],
			proceedings: [],
			unknown: new Set(),
			error: null,
		};
		if (oabs.status === "fulfilled") {
			for (const oab of oabs.value) {
				result.targets.push({
					source: "djen",
					targetKind: "oab",
					targetKey: oabKey(oab),
					lawyerName: oab.lawyerName,
					proceedingId: null,
					courtCode: null,
				});
			}
		} else {
			result.unknown.add("oab");
			result.error = oabs.reason;
		}
		if (proceedings.status === "fulfilled") {
			result.proceedings = proceedings.value;
			for (const proceeding of proceedings.value) {
				const target = {
					targetKind: "proceeding" as const,
					targetKey: proceeding.cnjNumber,
					lawyerName: null,
					proceedingId: proceeding.id,
					courtCode: proceeding.courtCode,
				};
				result.targets.push({ ...target, source: "djen" });
				if (this.#datajudEnabled && datajudIndex(proceeding.courtCode)) {
					result.targets.push({ ...target, source: "datajud" });
				}
			}
		} else {
			result.unknown.add("proceeding");
			result.error = proceedings.reason;
		}
		return result;
	}
}
