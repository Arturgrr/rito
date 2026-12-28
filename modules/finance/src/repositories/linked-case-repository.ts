import type { Transaction } from "@rito/db";
import { inArray, isNotNull, isNull, or, type SQL } from "drizzle-orm";
import type { PgColumn } from "drizzle-orm/pg-core";
import { agreements, expenses } from "../database/schema/index.ts";

/** De quais casos quem pergunta pode ver lançamento. O que não tem caso sempre aparece. */
export type CaseVisibility = "all" | { onlyCaseIds: readonly string[] };

/** Filtro de quem pode ver, para a coluna do caso de cada consulta. */
export function visibleCase(
	column: PgColumn,
	visibility: CaseVisibility,
): SQL | undefined {
	if (visibility === "all") return undefined;
	return or(isNull(column), inArray(column, [...visibility.onlyCaseIds]));
}

/** Casos citados em contrato ou despesa. */
export class LinkedCaseRepository {
	readonly #tx: Transaction;

	constructor(tx: Transaction) {
		this.#tx = tx;
	}

	async listIds(): Promise<string[]> {
		const linked = await this.#tx
			.selectDistinct({ caseId: agreements.caseId })
			.from(agreements)
			.where(isNotNull(agreements.caseId))
			.union(
				this.#tx
					.selectDistinct({ caseId: expenses.caseId })
					.from(expenses)
					.where(isNotNull(expenses.caseId)),
			);
		return linked.flatMap(({ caseId }) => caseId ?? []);
	}
}
