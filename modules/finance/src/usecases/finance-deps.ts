import type { CasesApi, ClientsApi } from "@rito/contracts";
import type { ModuleDb } from "@rito/db";
import { type CivilDate, type Logger, today } from "@rito/module-kit";

/** O que os usecases do financeiro recebem. */
export interface FinanceUseCaseDeps {
	db: ModuleDb;
	clients: ClientsApi;
	cases: CasesApi;
	logger: Logger;
	/** Relógio trocado nos testes de virada de dia e mês. */
	now: () => Date;
}

export const todayOf = ({ now }: Pick<FinanceUseCaseDeps, "now">): CivilDate =>
	today(now());
