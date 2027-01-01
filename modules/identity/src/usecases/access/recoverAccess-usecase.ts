import type { ModuleDb } from "@rito/db";
import { notFound, systemContext } from "@rito/module-kit";
import { AgentConnectionRepository } from "../../repositories/agent-connection-repository.ts";
import { OrganizationRepository } from "../../repositories/organization-repository.ts";
import { UserRepository } from "../../repositories/user-repository.ts";
import { anonymousContext } from "../anonymous-context.ts";

/**
 * Último recurso de quem perdeu a senha ou o celular do 2FA. Só o terminal do servidor chama isto.
 * A conta volta a ter só senha, e assim não abre nada até ativar o 2FA de novo.
 */
export class RecoverAccessUseCase {
	readonly #db: ModuleDb;
	readonly #hashPassword: (password: string) => Promise<string>;

	constructor(deps: {
		db: ModuleDb;
		hashPassword: (password: string) => Promise<string>;
	}) {
		this.#db = deps.db;
		this.#hashPassword = deps.hashPassword;
	}

	async execute(email: string, newPassword: string): Promise<void> {
		const password = await this.#hashPassword(newPassword);
		const address = email.trim().toLowerCase();
		const tenantId = await this.#db.run(anonymousContext(), ({ tx }) =>
			new OrganizationRepository(tx).findTenantIdByEmail(address),
		);
		if (!tenantId) throw notFound("Conta");
		const ctx = systemContext(tenantId, "recover-access");
		await this.#db.run(ctx, async ({ tx, audit }) => {
			const users = new UserRepository(tx);
			const userId = await users.disableTwoFactorByEmail(address);
			if (!userId) throw notFound("Conta");
			await users.replacePassword(userId, password);
			await users.removeTwoFactor(userId);
			await users.removeSessions(userId);
			await new AgentConnectionRepository(tx).revokeAll(userId);
			// Um link de nova senha pedido antes ainda abriria a conta, agora sem 2FA.
			await users.removeVerifications(userId);
			await audit({
				action: "account.recovered",
				entityType: "user",
				entityId: userId,
				summary:
					"Acesso recuperado pelo terminal do servidor: senha trocada e 2FA desligado.",
			});
		});
	}
}
