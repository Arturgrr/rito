import type { CasesApi, ClientsApi } from "@rito/contracts";
import type { ModuleDb } from "@rito/db";
import {
	AppError,
	type CivilDate,
	type Logger,
	type RequestContext,
	today,
} from "@rito/module-kit";
import { inArray, isNotNull, isNull, or, type SQL } from "drizzle-orm";
import type { PgColumn } from "drizzle-orm/pg-core";
import { agreements, expenses } from "../persistence/schema.ts";

export interface FinanceInput {
	db: ModuleDb;
	clients: ClientsApi;
	cases: CasesApi;
	logger: Logger;
	/** Relógio trocado nos testes de virada de dia e mês. */
	now?: () => Date;
}

export interface Links {
	clientId: string | null;
	caseId: string | null;
}

export type Shared = ReturnType<typeof createShared>;

export function createShared({
	db,
	clients,
	cases,
	logger,
	now = () => new Date(),
}: FinanceInput) {
	return {
		db,
		now,
		today: (): CivilDate => today(now()),

		async checkLinks(ctx: RequestContext, links: Links): Promise<void> {
			const { clientId, caseId } = links;
			const [, linkedCase] = await Promise.all([
				clientId ? clients.require(ctx, clientId) : null,
				caseId ? cases.require(ctx, caseId) : null,
			]);
			if (clientId && linkedCase && !linkedCase.clientIds.includes(clientId)) {
				throw new AppError("unprocessable", "Este caso não é deste cliente.");
			}
		},

		/**
		 * Filtro para o agente de IA: só lançamento sem caso ou de caso que o módulo `cases` mostra a
		 * ele. Vai na consulta para os totais também não revelarem o que foi escondido.
		 */
		async caseFilter(
			ctx: RequestContext,
		): Promise<(column: PgColumn) => SQL | undefined> {
			if (ctx.actor.kind !== "agent") return () => undefined;
			const linked = await db.run(ctx, ({ tx }) =>
				tx
					.selectDistinct({ caseId: agreements.caseId })
					.from(agreements)
					.where(isNotNull(agreements.caseId))
					.union(
						tx
							.selectDistinct({ caseId: expenses.caseId })
							.from(expenses)
							.where(isNotNull(expenses.caseId)),
					),
			);
			const ids = linked.flatMap(({ caseId }) => caseId ?? []);
			const found = ids.length > 0 ? await cases.getByIds(ctx, ids) : [];
			const visible = found.map(({ id }) => id);
			return (column) => or(isNull(column), inArray(column, visible));
		},

		/** Nome de cliente e caso é complemento: se o outro módulo falhar, os valores continuam na tela. */
		async withNames<Row extends Links>(
			ctx: RequestContext,
			rows: readonly Row[],
		): Promise<
			(Row & { clientName: string | null; caseTitle: string | null })[]
		> {
			const unique = (pick: (row: Row) => string | null) => [
				...new Set(rows.flatMap((row) => pick(row) ?? [])),
			];
			const lookup = async (
				ids: string[],
				load: (ids: string[]) => Promise<[string, string][]>,
			) => {
				if (ids.length === 0) return new Map<string, string>();
				try {
					return new Map(await load(ids));
				} catch (error) {
					logger.warn({ err: error }, "finance: names unavailable");
					return new Map<string, string>();
				}
			};
			const [clientNames, caseTitles] = await Promise.all([
				lookup(
					unique((row) => row.clientId),
					async (ids) =>
						(await clients.getByIds(ctx, ids)).map(({ id, name }) => [
							id,
							name,
						]),
				),
				lookup(
					unique((row) => row.caseId),
					async (ids) =>
						(await cases.getByIds(ctx, ids)).map(({ id, title }) => [
							id,
							title,
						]),
				),
			]);
			return rows.map((row) => ({
				...row,
				clientName: clientNames.get(row.clientId ?? "") ?? null,
				caseTitle: caseTitles.get(row.caseId ?? "") ?? null,
			}));
		},
	};
}
