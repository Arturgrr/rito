import type { ModuleDb } from "@rito/db";
import { PasswordAttemptRepository } from "../../repositories/password-attempt-repository.ts";
import { anonymousContext } from "../anonymous-context.ts";

/** A senha estava certa: a contagem daquele endereço recomeça. */
export class ClearPasswordAttemptsUseCase {
	readonly #db: ModuleDb;

	constructor(deps: { db: ModuleDb }) {
		this.#db = deps.db;
	}

	async execute(address: string): Promise<void> {
		await this.#db.run(anonymousContext(), ({ tx }) =>
			new PasswordAttemptRepository(tx).clear(address),
		);
	}
}
