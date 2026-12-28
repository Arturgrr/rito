import { fileURLToPath } from "node:url";
import {
	type AppointmentSummary,
	type DeadlineSummary,
	deadlineProposed,
	type FailedTask,
	type Member,
	type NoticeSummary,
	noticeReceived,
	type OabRegistration,
	type SyncStatus,
} from "@rito/contracts";
import { createTestDatabase, type TestDatabase } from "@rito/db/testing";
import type { Mail, Mailer } from "@rito/mailer";
import {
	type Actor,
	type EventDefinition,
	systemContext,
} from "@rito/module-kit";
import {
	recordingJobQueue,
	silentLogger,
	testContext,
} from "@rito/module-kit/testing";
import { afterAll, beforeAll } from "vitest";
import { eventSubscriptions } from "../events/subscriptions.ts";
import { notificationsModule } from "../index.ts";
import { notificationJobs } from "../jobs/notification-jobs.ts";
import { EmailProvider } from "../providers/email-provider.ts";
import type { PushMessage, PushTarget } from "../providers/push-provider.ts";
import {
	createNotificationUseCases,
	type OtherModules,
} from "../usecases/index.ts";
import { eventOf, notice, syncOk } from "./fixtures.ts";

/** Um banco por arquivo de teste, e escritórios novos quando o teste pedir. */
export function useOffices() {
	let database: TestDatabase;
	beforeAll(async () => {
		database = await createTestDatabase([
			{
				database: notificationsModule.database,
				migrationsFolder: fileURLToPath(
					new URL("../../migrations", import.meta.url),
				),
			},
		]);
	});
	afterAll(() => database?.close());
	return {
		createOffice: (at = "2026-12-28T10:00:00Z") => createOffice(database, at),
		/** Consulta sem o papel do módulo, para conferir o que a tela não mostra. */
		asOwner: <Row extends Record<string, unknown>>(
			text: string,
			values: unknown[],
		) => database.asOwner<Row>(text, values),
	};
}

export type Office = ReturnType<typeof createOffice>;

/** Um escritório com contratos falsos que o teste altera à vontade, e relógio controlado. */
function createOffice(database: TestDatabase, at: string) {
	const user = testContext();
	const userId = user.actor.kind === "user" ? user.actor.userId : "";
	const state = {
		now: new Date(at),
		members: [
			{ userId, name: "Ana", email: "ana@example.com", role: "owner" },
		] as Member[],
		deadlines: [] as DeadlineSummary[],
		appointments: [] as AppointmentSummary[],
		notices: [] as NoticeSummary[],
		sync: [syncOk()] as SyncStatus[],
		oabs: [
			{
				id: crypto.randomUUID(),
				userId,
				lawyerName: "Ana",
				number: "123456",
				state: "MG",
			},
		] as OabRegistration[],
		failedTasks: [] as FailedTask[],
		mailConfigured: true,
		mailError: null as Error | null,
		pushResult: "sent" as "sent" | "gone" | Error,
		down: new Set<string>(),
	};
	const mails: Mail[] = [];
	const pushes: (PushMessage & PushTarget)[] = [];
	const answer = async <T>(name: string, value: () => T): Promise<T> => {
		if (state.down.has(name)) throw new Error(`${name} fora do ar`);
		return value();
	};
	const unused = async () => {
		throw new Error("não usado neste módulo");
	};
	const others: OtherModules = {
		identity: {
			listActiveTenants: unused,
			getTenant: unused,
			listOabRegistrations: () => answer("identity", () => state.oabs),
			listMembers: () => answer("identity", () => state.members),
		},
		deadlines: {
			publicationDate: unused,
			compute: unused,
			listByCase: unused,
			listPending: (_ctx, { until }) =>
				answer("deadlines", () =>
					state.deadlines.filter(
						(item) =>
							item.earliestOn <= until &&
							["proposed", "open"].includes(item.status),
					),
				),
		},
		agenda: {
			listBetween: (_ctx, { from, to }) =>
				answer("agenda", () =>
					state.appointments.filter(
						(item) =>
							Date.parse(item.startsAt) < Date.parse(to) &&
							Date.parse(item.endsAt) > Date.parse(from),
					),
				),
		},
		courts: {
			listUnhandledNotices: (_ctx, limit) =>
				answer("courts", () => state.notices.slice(0, limit)),
			syncStatus: () => answer("courts", () => state.sync),
		},
		system: {
			listFailedTasks: () => answer("system", () => state.failedTasks),
		},
	};
	const mailer: Mailer = {
		get configured() {
			return state.mailConfigured;
		},
		async send(mail) {
			if (state.mailError) throw state.mailError;
			mails.push(mail);
		},
	};
	const build = () => {
		const useCases = createNotificationUseCases({
			...others,
			db: database.forModule("notifications"),
			email: new EmailProvider({ mailer }),
			push: {
				publicKey: "chave",
				async send(target, message) {
					if (state.pushResult instanceof Error) throw state.pushResult;
					if (state.pushResult === "sent")
						pushes.push({ ...target, ...message });
					return state.pushResult;
				},
			},
			publicUrl: "https://rito.example.com",
			jobs: recordingJobQueue(),
			logger: silentLogger,
			now: () => state.now,
		});
		return {
			useCases,
			jobs: notificationJobs(useCases),
			subscriptions: eventSubscriptions(useCases.alerts),
		};
	};
	let service = build();
	const system = systemContext(user.tenantId, "teste");
	async function emit(
		event: EventDefinition,
		payload: unknown,
		options: { id?: string; actor?: Actor; occurredAt?: string } = {},
	) {
		for (const subscription of service.subscriptions) {
			if (subscription.event.name !== event.name) continue;
			await subscription.handle(system, {
				id: options.id ?? crypto.randomUUID(),
				name: event.name,
				tenantId: user.tenantId,
				occurredAt: options.occurredAt ?? state.now.toISOString(),
				actor: options.actor ?? { kind: "system", job: "x" },
				payload,
			});
		}
	}
	const inbox = async (unreadOnly = false) =>
		(
			await service.useCases.inbox.listNotifications.execute(user, {
				page: 1,
				pageSize: 100,
				unreadOnly,
			})
		).items;
	/** Uma chegada como a do Rito real: a publicação e o que ele achou no texto dela. */
	async function arrive(availableOn: string, item?: DeadlineSummary) {
		const payload = notice(availableOn);
		await emit(noticeReceived, payload);
		if (item) {
			state.deadlines.push(item);
			await emit(deadlineProposed, eventOf(item, availableOn));
		}
		return payload.noticeId;
	}
	return {
		user,
		userId,
		state,
		mails,
		pushes,
		get useCases() {
			return service.useCases;
		},
		/** O módulo lê na subida quais canais existem. */
		restart() {
			service = build();
		},
		advance(minutes: number) {
			state.now = new Date(state.now.getTime() + minutes * 60_000);
		},
		async runJob(name: string) {
			const job = service.jobs.find((item) => item.name === name);
			if (!job) throw new Error(`sem rotina ${name}`);
			await job.run(system, {});
		},
		emit,
		inbox,
		arrive,
		titles: async (unreadOnly = true) =>
			(await inbox(unreadOnly)).map(({ title }) => title),
		deliveries: async () =>
			(
				await service.useCases.deliveries.listNotificationDeliveries.execute(
					user,
					{
						page: 1,
						pageSize: 100,
						failedOnly: false,
					},
				)
			).items,
	};
}
