import type { CasesApi, ClientsApi } from "@rito/contracts";
import { AppError, type Logger, type RequestContext } from "@rito/module-kit";
import { textFor } from "./finance-access.ts";

export interface Links {
	clientId: string | null;
	caseId: string | null;
}

export async function assertLinks(
	{ clients, cases }: { clients: ClientsApi; cases: CasesApi },
	ctx: RequestContext,
	links: Links,
): Promise<void> {
	const { clientId, caseId } = links;
	const [, linkedCase] = await Promise.all([
		clientId ? clients.require(ctx, clientId) : null,
		caseId ? cases.require(ctx, caseId) : null,
	]);
	if (clientId && linkedCase && !linkedCase.clientIds.includes(clientId)) {
		throw new AppError("unprocessable", "Este caso não é deste cliente.");
	}
}

/** Nome de cliente e caso é complemento: se o outro módulo falhar, os valores continuam na tela. */
export async function withNames<Row extends Links>(
	{
		clients,
		cases,
		logger,
	}: { clients: ClientsApi; cases: CasesApi; logger: Logger },
	ctx: RequestContext,
	rows: readonly Row[],
): Promise<(Row & { clientName: string | null; caseTitle: string | null })[]> {
	const unique = (pick: (row: Row) => string | null) => [
		...new Set(rows.flatMap((row) => pick(row) ?? [])),
	];
	const lookup = async (
		ids: string[],
		load: (ids: string[]) => Promise<[string, string][]>,
	) => {
		if (ids.length === 0) return new Map<string, string>();
		try {
			const names = await load(ids);
			return new Map(
				names.map(([id, name]) => [id, textFor(ctx, name)] as const),
			);
		} catch (error) {
			logger.warn({ err: error }, "finance: names unavailable");
			return new Map<string, string>();
		}
	};
	const [clientNames, caseTitles] = await Promise.all([
		lookup(
			unique((row) => row.clientId),
			async (ids) =>
				(await clients.getByIds(ctx, ids)).map(({ id, name }) => [id, name]),
		),
		lookup(
			unique((row) => row.caseId),
			async (ids) =>
				(await cases.getByIds(ctx, ids)).map(({ id, title }) => [id, title]),
		),
	]);
	return rows.map((row) => ({
		...row,
		clientName: clientNames.get(row.clientId ?? "") ?? null,
		caseTitle: caseTitles.get(row.caseId ?? "") ?? null,
	}));
}
