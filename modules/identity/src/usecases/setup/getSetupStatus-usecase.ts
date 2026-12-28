import type { ModuleDb } from "@rito/db";
import { UserRepository } from "../../repositories/user-repository.ts";
import { anonymousContext } from "../anonymous-context.ts";

export class GetSetupStatusUseCase {
	readonly #db: ModuleDb;

	constructor(deps: { db: ModuleDb }) {
		this.#db = deps.db;
	}

	async execute(): Promise<{ needed: boolean }> {
		const configured = await this.#db.run(anonymousContext(), ({ tx }) =>
			new UserRepository(tx).hasAny(),
		);
		return { needed: !configured };
	}
}
