import type { Logger, RequestContext } from "@rito/module-kit";
import type { CaseSearch } from "../../repositories/case-repository.ts";
import type { SearchClientsUseCase } from "../clients/searchClients-usecase.ts";
import { onlyDigits } from "../proceedings/cnj.ts";
import { normalize } from "../text.ts";

const CLIENT_MATCHES = 50;

/** Se a busca de clientes falhar, o caso ainda é achado pelo título, pela parte e pelo número. */
export async function toCaseSearch(
	ctx: RequestContext,
	query: string,
	deps: { searchClients: SearchClientsUseCase; logger: Logger },
): Promise<CaseSearch> {
	const words = normalize(query).split(" ").filter(Boolean).slice(0, 10);
	if (words.length === 0) return { words, clientIds: [] };
	const digits = onlyDigits(query);
	const looksLikeCnj = digits.length >= 4 && /^[\d.\-\s]+$/.test(query);
	const clientIds = await deps.searchClients
		.execute(ctx, query, CLIENT_MATCHES)
		.then((found) => found.map((client) => client.id))
		.catch((error: unknown) => {
			deps.logger.warn({ err: error }, "case search without client names");
			return [];
		});
	return { words, cnjDigits: looksLikeCnj ? digits : undefined, clientIds };
}
