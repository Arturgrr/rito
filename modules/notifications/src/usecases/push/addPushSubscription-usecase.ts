import { ECDH } from "node:crypto";
import type { ModuleDb } from "@rito/db";
import { AppError, assertHuman, type RequestContext } from "@rito/module-kit";
import {
	isPushEndpoint,
	type PushProvider,
	type PushTarget,
} from "../../providers/push-provider.ts";
import { PushSubscriptionRepository } from "../../repositories/push-subscription-repository.ts";

const MAX_DEVICES = 20;

export class AddPushSubscriptionUseCase {
	readonly #db: ModuleDb;
	readonly #push: PushProvider | null;

	constructor(deps: { db: ModuleDb; push: PushProvider | null }) {
		this.#db = deps.db;
		this.#push = deps.push;
	}

	async execute(ctx: RequestContext, target: PushTarget): Promise<void> {
		assertHuman(ctx, "push_subscription.create");
		const { userId } = ctx.actor;
		if (!this.#push) {
			throw new AppError(
				"unprocessable",
				"O aviso por push não foi configurado no servidor.",
			);
		}
		if (!isPushEndpoint(target.endpoint)) {
			throw new AppError(
				"invalid_input",
				"Este navegador usa um serviço de push que o Rito não reconhece.",
			);
		}
		if (!isPublicKey(target.p256dh)) {
			throw new AppError(
				"invalid_input",
				"O navegador enviou uma chave de push inválida.",
			);
		}
		await this.#db.run(ctx, async ({ tx, audit }) => {
			const subscriptions = new PushSubscriptionRepository(tx);
			const others = await subscriptions.countOthers(userId, target.endpoint);
			if (others >= MAX_DEVICES) {
				throw new AppError(
					"unprocessable",
					"Há aparelhos demais recebendo avisos. Desative algum antes.",
				);
			}
			// O mesmo navegador pode trocar de pessoa: vale quem ativou por último.
			await subscriptions.save({ ...target, tenantId: ctx.tenantId, userId });
			await audit({
				action: "push_subscription.created",
				entityType: "push_subscription",
				entityId: null,
				summary: "Avisos por push ativados em um aparelho.",
			});
		});
	}
}

/** Chave malformada faria todo envio falhar, e as falhas contam para o disjuntor de todos. */
function isPublicKey(value: string): boolean {
	try {
		ECDH.convertKey(value, "prime256v1", "base64url", "hex", "compressed");
		return true;
	} catch {
		return false;
	}
}
