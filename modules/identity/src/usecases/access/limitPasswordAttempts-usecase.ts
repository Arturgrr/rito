import type { ModuleDb } from "@rito/db";
import { PasswordAttemptRepository } from "../../repositories/password-attempt-repository.ts";
import { anonymousContext } from "../anonymous-context.ts";

const MAX_FAILURES = 5;
const LOCK_MS = 15 * 60_000;

/**
 * Cinco senhas erradas do mesmo endereço de internet bloqueiam esse endereço por 15 minutos. O limite não é
 * por conta: se fosse, quem soubesse o e-mail da advogada conseguiria deixá-la fora do Rito num dia de prazo.
 */
export class LimitPasswordAttemptsUseCase {
	readonly #db: ModuleDb;
	readonly #now: () => Date;

	constructor(deps: { db: ModuleDb; now?: () => Date }) {
		this.#db = deps.db;
		this.#now = deps.now ?? (() => new Date());
	}

	/** Chame antes de conferir a senha. `false`: bloqueado, nem confira. */
	async execute(address: string): Promise<boolean> {
		const now = this.#now();
		const expiredBefore = new Date(now.getTime() - LOCK_MS);
		return this.#db.run(anonymousContext(), async ({ tx }) => {
			const attempts = new PasswordAttemptRepository(tx);
			const allowed = await attempts.count(address, {
				max: MAX_FAILURES,
				now,
				expiredBefore,
			});
			// Com folga, para não disputar a linha de outro endereço que ainda está tentando.
			await attempts.removeOlderThan(
				new Date(now.getTime() - 24 * 60 * 60_000),
			);
			return allowed;
		});
	}
}
