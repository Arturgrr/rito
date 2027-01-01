import type { ModuleDb } from "@rito/db";
import type { Logger, RequestContext } from "@rito/module-kit";
import type { PushProvider } from "../../providers/push-provider.ts";
import { PushSubscriptionRepository } from "../../repositories/push-subscription-repository.ts";
import { absoluteUrl } from "../links.ts";
import type { AlertMessage } from "./alert-message.ts";
import { type Outcome, reasonOf } from "./outcome.ts";

export async function sendPush(
	{
		db,
		push,
		publicUrl,
		logger,
	}: {
		db: ModuleDb;
		push: PushProvider | null;
		publicUrl: string;
		logger: Logger;
	},
	ctx: RequestContext,
	userId: string,
	batchId: string,
	message: AlertMessage,
): Promise<Outcome> {
	if (!push)
		return { error: "Push não configurado no servidor.", retry: false };
	const targets = await db.run(ctx, ({ tx }) =>
		new PushSubscriptionRepository(tx).listByUser(userId),
	);
	const results = await Promise.allSettled(
		targets.map((target) =>
			push.send(target, {
				title: "Rito",
				body: message.lines.map(({ text }) => text).join("\n"),
				url: absoluteUrl(publicUrl, message.path),
				tag: batchId,
			}),
		),
	);
	const gone = targets.filter((_, index) => {
		const result = results[index];
		return result?.status === "fulfilled" && result.value === "gone";
	});
	if (gone.length > 0) {
		await db.run(ctx, ({ tx }) =>
			new PushSubscriptionRepository(tx).removeAll(gone.map(({ id }) => id)),
		);
	}
	if (
		results.some(
			(result) => result.status === "fulfilled" && result.value === "sent",
		)
	) {
		return "sent";
	}
	const failure = results.find((result) => result.status === "rejected");
	if (failure) logger.error({ err: failure.reason }, "push delivery failed");
	return failure
		? { error: reasonOf(failure.reason), retry: true }
		: { error: "Nenhum aparelho com aviso ativo.", retry: false };
}
