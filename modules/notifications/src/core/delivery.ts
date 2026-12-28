import { createHash } from "node:crypto";
import type {
	AgendaApi,
	CourtsApi,
	DeadlinesApi,
	IdentityApi,
	Member,
	SystemApi,
} from "@rito/contracts";
import type { ModuleDb } from "@rito/db";
import type { Mailer } from "@rito/mailer";
import {
	AppError,
	CircuitBreaker,
	type CivilDate,
	type Logger,
	type RequestContext,
	today,
} from "@rito/module-kit";
import { and, asc, eq, inArray, isNull, lte, or } from "drizzle-orm";
import {
	deliveries,
	notifications,
	pushSubscriptions,
} from "../database/schema/index.ts";
import { loadCurrentState } from "./current-state.ts";
import { composeDigest, gatherDigest, isWeekend } from "./digest.ts";
import {
	absoluteUrl,
	type EmailContent,
	type EmailSection,
	renderEmail,
} from "./email.ts";
import { paths } from "./links.ts";
import { waitingOldNotices } from "./old-arrivals.ts";
import { loadChannels } from "./preferences.ts";
import type { PushSender } from "./push.ts";
import { endOfDay, plural } from "./text.ts";

const MINUTE = 60_000;
/** Espera antes de cada nova tentativa. Depois da última, fica como falha para a pessoa ver. */
const RETRY_AFTER_MS = [1, 5, 15, 60, 180, 360, 720].map((n) => n * MINUTE);
/** Envio sem resposta há mais que isto é de um processo que caiu no meio. */
const ABANDONED_AFTER_MS = 10 * MINUTE;
const SEND_TIMEOUT_MS = 20_000;
const BATCH_SIZE = 500;
const MAX_EMAIL_LINES = 20;
const MAX_PUSH_LINES = 3;

type Delivery = typeof deliveries.$inferSelect;
type Notification = typeof notifications.$inferSelect;
interface Item {
	delivery: Delivery;
	notification: Notification | null;
}
type Outcome = "sent" | "cancelled" | { error: string; retry: boolean };

export function createDeliveryService(input: {
	db: ModuleDb;
	deps: {
		identity: IdentityApi;
		deadlines: DeadlinesApi;
		agenda: AgendaApi;
		courts: CourtsApi;
		system: SystemApi;
	};
	mailer: Mailer;
	push: PushSender | null;
	publicUrl: string;
	logger: Logger;
	now: () => Date;
}) {
	const { db, deps, mailer, push, publicUrl, logger, now } = input;
	const breaker = new CircuitBreaker({ service: "O envio de e-mail" });
	let mailFailing = false;

	/** Reserva o que está na hora. Dois processos ao mesmo tempo nunca pegam o mesmo envio. */
	async function claim(ctx: RequestContext): Promise<Item[]> {
		const at = now();
		return db.run(ctx, async ({ tx }) => {
			const due = await tx
				.select()
				.from(deliveries)
				.where(
					or(
						and(
							inArray(deliveries.status, ["pending", "failed"]),
							lte(deliveries.nextAttemptAt, at),
						),
						and(
							eq(deliveries.status, "sending"),
							lte(
								deliveries.claimedAt,
								new Date(at.getTime() - ABANDONED_AFTER_MS),
							),
						),
					),
				)
				.orderBy(asc(deliveries.id))
				.limit(BATCH_SIZE)
				.for("update", { skipLocked: true });
			const expired = due.filter((row) => row.expiresAt && row.expiresAt <= at);
			if (expired.length > 0) {
				// Falha que passou da hora continua visível como falha; o que nem tentou foi só superado.
				for (const status of ["failed", "cancelled"] as const) {
					const ids = expired
						.filter((row) => row.attempts > 0 === (status === "failed"))
						.map(({ id }) => id);
					if (ids.length === 0) continue;
					await tx
						.update(deliveries)
						.set({ status, nextAttemptAt: null })
						.where(inArray(deliveries.id, ids));
				}
			}
			// Os avisos novos de cada pessoa saem juntos, um e-mail e um push. Quem repete fica no lote antigo.
			const newBatches = new Map<string, string>();
			const claimed: Delivery[] = [];
			for (const row of due) {
				if (expired.includes(row)) continue;
				let batchId = row.batchId;
				if (!batchId) {
					const group = row.digestOn ? row.id : `${row.channel} ${row.userId}`;
					batchId = newBatches.get(group) ?? crypto.randomUUID();
					newBatches.set(group, batchId);
				}
				const [updated] = await tx
					.update(deliveries)
					.set({
						status: "sending",
						claimedAt: at,
						batchId,
						attempts: row.attempts + 1,
					})
					.where(eq(deliveries.id, row.id))
					.returning();
				if (updated) claimed.push(updated);
			}
			const ids = claimed.flatMap(({ notificationId }) => notificationId ?? []);
			const related =
				ids.length === 0
					? []
					: await tx
							.select()
							.from(notifications)
							.where(inArray(notifications.id, ids));
			const byId = new Map(related.map((row) => [row.id, row]));
			return claimed.map((delivery) => ({
				delivery,
				notification: byId.get(delivery.notificationId ?? "") ?? null,
			}));
		});
	}

	async function finish(
		ctx: RequestContext,
		items: readonly Item[],
		outcome: Outcome,
	) {
		if (items.length === 0) return;
		const at = now();
		await db.run(ctx, async ({ tx }) => {
			for (const { delivery } of items) {
				const wait = RETRY_AFTER_MS[delivery.attempts - 1];
				const changes =
					typeof outcome === "string"
						? {
								status: outcome,
								nextAttemptAt: null,
								lastError: null,
								...(outcome === "sent" ? { sentAt: at } : {}),
							}
						: {
								status: "failed" as const,
								lastError: outcome.error.slice(0, 300),
								nextAttemptAt:
									outcome.retry && wait !== undefined
										? new Date(at.getTime() + wait)
										: null,
							};
				await tx
					.update(deliveries)
					.set(changes)
					.where(
						and(
							eq(deliveries.id, delivery.id),
							eq(deliveries.status, "sending"),
						),
					);
			}
		});
	}

	/** Se não der para conferir, envia: um lembrete a mais incomoda, um a menos perde prazo. */
	async function splitStale(ctx: RequestContext, items: readonly Item[]) {
		const subjectOf = ({ notification }: Item) =>
			notification?.needsRecheck
				? {
						type: notification.subjectType,
						id: notification.subjectId,
						state: notification.subjectState,
					}
				: null;
		try {
			const isCurrent = await loadCurrentState(
				deps,
				ctx,
				items.flatMap((item) => subjectOf(item) ?? []),
			);
			const valid = (item: Item) => {
				const subject = subjectOf(item);
				return subject === null || isCurrent(subject);
			};
			return {
				current: items.filter(valid),
				stale: items.filter((item) => !valid(item)),
			};
		} catch (error) {
			logger.warn({ err: error }, "could not recheck reminders");
			return { current: items, stale: [] };
		}
	}

	async function mail(
		to: string,
		batchId: string,
		content: EmailContent,
	): Promise<Outcome> {
		if (!mailer.configured) {
			return { error: "E-mail não configurado no servidor.", retry: true };
		}
		// A chave muda com o conteúdo: a Resend recusa a mesma chave com texto diferente.
		const digest = createHash("sha256")
			.update(content.subject)
			.update(content.text)
			.digest("hex")
			.slice(0, 16);
		try {
			await breaker.run(() =>
				withTimeout(
					mailer.send({
						to,
						...content,
						idempotencyKey: `rito-${batchId}-${digest}`,
					}),
				),
			);
			mailFailing = false;
			return "sent";
		} catch (error) {
			mailFailing = true;
			logger.error({ err: error }, "email delivery failed");
			return { error: reasonOf(error), retry: true };
		}
	}

	async function sendDigest(
		ctx: RequestContext,
		member: Member,
		batchId: string,
		on: CivilDate,
	): Promise<Outcome> {
		// Há no máximo um aviso não lido por processo.
		const own = await db.run(ctx, async ({ tx }) => ({
			movements: await tx.$count(
				notifications,
				and(
					eq(notifications.userId, member.userId),
					eq(notifications.category, "movement"),
					eq(notifications.inApp, true),
					isNull(notifications.readAt),
				),
			),
			oldNotices: await waitingOldNotices(tx),
		}));
		const digest = composeDigest({
			...(await gatherDigest(deps, ctx, { on, now: now(), logger })),
			...own,
		});
		if (digest.quiet && isWeekend(on)) return "cancelled";
		return mail(member.email, batchId, renderEmail({ ...digest, publicUrl }));
	}

	async function sendPush(
		ctx: RequestContext,
		userId: string,
		batchId: string,
		message: AlertMessage,
	): Promise<Outcome> {
		if (!push)
			return { error: "Push não configurado no servidor.", retry: false };
		const targets = await db.run(ctx, ({ tx }) =>
			tx
				.select()
				.from(pushSubscriptions)
				.where(eq(pushSubscriptions.userId, userId)),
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
				tx.delete(pushSubscriptions).where(
					inArray(
						pushSubscriptions.id,
						gone.map(({ id }) => id),
					),
				),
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

	async function sendBatch(
		ctx: RequestContext,
		members: readonly Member[],
		items: readonly Item[],
	): Promise<Outcome> {
		const [first] = items;
		const member = members.find(
			({ userId }) => userId === first?.delivery.userId,
		);
		// Quem saiu do escritório não recebe mais nada dele.
		if (!first || !member) return "cancelled";
		const { digestOn, channel, id } = first.delivery;
		const batchId = first.delivery.batchId ?? id;
		if (digestOn) return sendDigest(ctx, member, batchId, digestOn);
		const alerts = items.flatMap(({ notification }) => notification ?? []);
		if (alerts.length === 0) return "cancelled";
		if (channel === "push") {
			return sendPush(
				ctx,
				member.userId,
				batchId,
				summarize(alerts, MAX_PUSH_LINES),
			);
		}
		const { subject, lines } = summarize(alerts, MAX_EMAIL_LINES);
		return mail(
			member.email,
			batchId,
			renderEmail({
				subject: `Rito: ${subject}`,
				sections: [{ lines }],
				publicUrl,
			}),
		);
	}

	return {
		/** Último envio falhou, neste processo. */
		isMailFailing: () => mailFailing,

		async deliverPending(ctx: RequestContext): Promise<void> {
			const claimed = await claim(ctx);
			if (claimed.length === 0) return;
			const { current, stale } = await splitStale(ctx, claimed);
			await finish(ctx, stale, "cancelled");
			const members = await deps.identity.listMembers(ctx);
			const batches = Map.groupBy(current, ({ delivery }) => delivery.batchId);
			for (const items of batches.values()) {
				await finish(ctx, items, await sendBatch(ctx, members, items));
			}
		},

		/** Uma vez por dia e pessoa. O conteúdo é montado só na hora do envio. */
		async queueDigest(ctx: RequestContext): Promise<void> {
			if (!mailer.configured) return;
			const on = today(now());
			const members = await deps.identity.listMembers(ctx);
			await db.run(ctx, async ({ tx }) => {
				const userIds = members.map(({ userId }) => userId);
				const channelsOf = await loadChannels(tx, userIds);
				const rows = userIds
					.filter((userId) => channelsOf(userId, "digest").email)
					.map((userId) => ({
						tenantId: ctx.tenantId,
						userId,
						channel: "email" as const,
						digestOn: on,
						nextAttemptAt: now(),
						expiresAt: endOfDay(on),
					}));
				if (rows.length > 0) {
					await tx.insert(deliveries).values(rows).onConflictDoNothing();
				}
			});
		},
	};
}

interface AlertMessage {
	subject: string;
	lines: EmailSection["lines"];
	path: string;
}

/** A primeira consulta ao DJEN pode trazer centenas de publicações: a pessoa recebe um aviso, não centenas. */
function summarize(
	alerts: readonly Notification[],
	maxLines: number,
): AlertMessage {
	const lines = alerts.map(({ outsideText, path }) => ({
		text: outsideText,
		path,
	}));
	const [only, ...others] = lines;
	const extra = lines.length - maxLines;
	return {
		subject:
			only && others.length === 0
				? only.text.replace(/\.$/, "")
				: plural(lines.length, "aviso", "avisos"),
		lines:
			extra > 0
				? [
						...lines.slice(0, maxLines),
						{ text: `e mais ${extra}. Veja todos no Rito.`, path: paths.home },
					]
				: lines,
		path: only && others.length === 0 ? only.path : paths.home,
	};
}

/** A chave de idempotência cobre o caso de o envio terminar depois do tempo limite. */
async function withTimeout<T>(work: Promise<T>): Promise<T> {
	let timer: NodeJS.Timeout | undefined;
	const expired = new Promise<never>((_, reject) => {
		timer = setTimeout(
			() => reject(new Error("O serviço de e-mail não respondeu a tempo.")),
			SEND_TIMEOUT_MS,
		);
	});
	try {
		return await Promise.race([work, expired]);
	} finally {
		clearTimeout(timer);
	}
}

/** Vai para a tela de envios: só frase nossa, sem código entre parênteses. O erro inteiro fica no log. */
function reasonOf(error: unknown): string {
	if (error instanceof AppError) return error.message;
	const message = error instanceof Error ? error.message : "";
	return /^O serviço de (?:e-mail|push) /.test(message)
		? message.replace(/ \([^)]*\)/g, "")
		: "O envio falhou por um problema no Rito.";
}
