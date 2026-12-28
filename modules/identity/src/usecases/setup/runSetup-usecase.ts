import { timingSafeEqual } from "node:crypto";
import type { ModuleDb } from "@rito/db";
import { AppError } from "@rito/module-kit";
import { OrganizationRepository } from "../../repositories/organization-repository.ts";
import { UserRepository } from "../../repositories/user-repository.ts";
import { anonymousContext } from "../anonymous-context.ts";

export interface SetupInput {
	setupToken: string;
	officeName: string;
	name: string;
	email: string;
	password: string;
}

/** Cria o primeiro usuário e o escritório. Só funciona com o banco vazio e o token do servidor. */
export class RunSetupUseCase {
	readonly #db: ModuleDb;
	readonly #setupToken: string | undefined;
	readonly #hashPassword: (password: string) => Promise<string>;

	constructor(deps: {
		db: ModuleDb;
		setupToken: string | undefined;
		hashPassword: (password: string) => Promise<string>;
	}) {
		this.#db = deps.db;
		this.#setupToken = deps.setupToken;
		this.#hashPassword = deps.hashPassword;
	}

	async execute(data: SetupInput): Promise<void> {
		if (!this.#setupToken || !sameText(data.setupToken, this.#setupToken)) {
			throw new AppError("forbidden", "Código de instalação inválido.");
		}
		const password = await this.#hashPassword(data.password);
		await this.#db.run(anonymousContext(), async ({ tx }) => {
			const users = new UserRepository(tx);
			const organizations = new OrganizationRepository(tx);
			await users.lockSetup();
			if (await users.hasAny()) {
				throw new AppError("conflict", "O Rito já foi configurado.");
			}
			const now = new Date();
			const userId = await users.create({
				name: data.name,
				email: data.email.toLowerCase(),
			});
			const organizationId = await organizations.create({
				name: data.officeName,
				slug: "principal",
				createdAt: now,
			});
			await users.createPassword(userId, password, now);
			await organizations.addMember({
				organizationId,
				userId,
				role: "owner",
				createdAt: now,
			});
		});
	}
}

function sameText(a: string, b: string): boolean {
	const left = Buffer.from(a);
	const right = Buffer.from(b);
	return left.length === right.length && timingSafeEqual(left, right);
}
