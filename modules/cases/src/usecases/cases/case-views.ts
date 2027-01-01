import type { CaseSummary, ClientSummary } from "@rito/contracts";
import type { Logger, RequestContext } from "@rito/module-kit";
import type { LoadedCase } from "../../repositories/case-repository.ts";
import type { GetClientSummariesUseCase } from "../clients/getClientSummaries-usecase.ts";
import {
	toProceedingDetail,
	toProceedingSummary,
} from "../proceedings/proceeding-views.ts";
import { textFor } from "../text.ts";

export function toCaseSummary(
	ctx: RequestContext,
	{ row, clientIds, proceedings }: LoadedCase,
): CaseSummary {
	return {
		id: row.id,
		title: textFor(ctx).show(row.title),
		area: row.area,
		status: row.status,
		clientIds,
		proceedings: proceedings.map(toProceedingSummary),
	};
}

/** Caso com o nome dos clientes. Use fora da transação: os nomes são lidos em outra. */
export class CaseViews {
	readonly #getClientSummaries: GetClientSummariesUseCase;
	readonly #logger: Logger;

	constructor(deps: {
		getClientSummaries: GetClientSummariesUseCase;
		logger: Logger;
	}) {
		this.#getClientSummaries = deps.getClientSummaries;
		this.#logger = deps.logger;
	}

	async list(ctx: RequestContext, loaded: readonly LoadedCase[]) {
		const names = await this.#clientNames(
			ctx,
			loaded.flatMap((item) => item.clientIds),
		);
		return loaded.map((item) => toListItem(ctx, item, names));
	}

	async detail(ctx: RequestContext, loaded: LoadedCase) {
		const names = await this.#clientNames(ctx, loaded.clientIds);
		return {
			...toListItem(ctx, loaded, names),
			proceedings: loaded.proceedings.map(toProceedingDetail),
			description: textFor(ctx).showNullable(loaded.row.description),
			agentAccess: loaded.row.agentAccess,
			closedAt: loaded.row.closedAt?.toISOString() ?? null,
			createdAt: loaded.row.createdAt.toISOString(),
		};
	}

	/** Se a leitura dos clientes falhar, o caso continua abrindo, só que sem os nomes. */
	async #clientNames(
		ctx: RequestContext,
		ids: readonly string[],
	): Promise<Map<string, ClientSummary>> {
		if (ids.length === 0) return new Map();
		try {
			const found = await this.#getClientSummaries.execute(ctx, [
				...new Set(ids),
			]);
			return new Map(found.map((client) => [client.id, client]));
		} catch (error) {
			this.#logger.warn({ err: error }, "client names unavailable");
			return new Map();
		}
	}
}

function toListItem(
	ctx: RequestContext,
	item: LoadedCase,
	names: ReadonlyMap<string, ClientSummary>,
) {
	const text = textFor(ctx);
	return {
		...toCaseSummary(ctx, item),
		clients: item.clientIds.map((id) => ({
			id,
			name: names.get(id)?.name ?? null,
		})),
		opposingParty: text.showNullable(item.row.opposingParty),
		urgencyNotes: text.showNullable(item.row.urgencyNotes),
		visibleToAgents: item.visibleToAgents,
		updatedAt: item.row.updatedAt.toISOString(),
	};
}
