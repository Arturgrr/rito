import type { ClientQualification } from "@rito/contracts";
import type { ModuleDb } from "@rito/db";
import { assertNotAgent, type RequestContext } from "@rito/module-kit";
import { ClientRepository } from "../../repositories/client-repository.ts";
import { requireClient } from "./client-rules.ts";

export class GetClientQualificationUseCase {
	readonly #db: ModuleDb;

	constructor(deps: { db: ModuleDb }) {
		this.#db = deps.db;
	}

	async execute(ctx: RequestContext, id: string): Promise<ClientQualification> {
		assertNotAgent(ctx, "client.read_qualification");
		const row = await this.#db.run(ctx, ({ tx }) =>
			requireClient(new ClientRepository(tx), id),
		);
		return {
			id: row.id,
			kind: row.kind,
			name: row.name,
			document: row.document,
			identityCard: row.identityCard,
			nationality: row.nationality,
			maritalStatus: row.maritalStatus,
			occupation: row.occupation,
			email: row.email,
			phone: row.phone,
			address: row.address,
		};
	}
}
