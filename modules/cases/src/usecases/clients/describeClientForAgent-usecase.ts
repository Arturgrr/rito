import type { ClientSummary } from "@rito/contracts";
import type { ModuleDb } from "@rito/db";
import type { RequestContext } from "@rito/module-kit";
import { ClientRepository } from "../../repositories/client-repository.ts";
import {
	type ClientInput,
	FIELD_LABELS,
	requireClient,
} from "./client-rules.ts";
import { toClientSummary } from "./client-views.ts";

/** O que uma peça costuma pedir na qualificação da parte. */
const QUALIFICATION_FIELDS = {
	person: [
		"document",
		"identityCard",
		"nationality",
		"maritalStatus",
		"occupation",
		"address",
	],
	company: ["document", "address"],
} as const satisfies Record<
	ClientSummary["kind"],
	readonly (keyof ClientInput)[]
>;

/** Diz o que falta na qualificação sem mostrar nenhum valor. */
export class DescribeClientForAgentUseCase {
	readonly #db: ModuleDb;

	constructor(deps: { db: ModuleDb }) {
		this.#db = deps.db;
	}

	async execute(ctx: RequestContext, id: string) {
		const row = await this.#db.run(ctx, ({ tx }) =>
			requireClient(new ClientRepository(tx), id),
		);
		return {
			...toClientSummary(ctx, row),
			missingForPleadings: QUALIFICATION_FIELDS[row.kind]
				.filter((field) => !row[field])
				.map((field) => FIELD_LABELS[field]),
		};
	}
}
