import type { ModuleDb } from "@rito/db";
import { UserRepository } from "../../repositories/user-repository.ts";
import { anonymousContext } from "../anonymous-context.ts";

export class GetSetupStatusUseCase {
	readonly #db: ModuleDb;
	readonly #needsToken: boolean;

	constructor(deps: { db: ModuleDb; setupToken: string | undefined }) {
		this.#db = deps.db;
		this.#needsToken = deps.setupToken !== undefined;
	}

	async execute(): Promise<{ needed: boolean; needsToken: boolean }> {
		const configured = await this.#db.run(anonymousContext(), ({ tx }) =>
			new UserRepository(tx).hasAny(),
		);
		return { needed: !configured, needsToken: this.#needsToken };
	}
}
