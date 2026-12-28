import { createHash } from "node:crypto";
import type { DeadlineSummary, Member } from "@rito/contracts";
import type { Transaction, UnitOfWork } from "@rito/db";
import {
	addDays,
	type CivilDate,
	type RequestContext,
	weekday,
} from "@rito/module-kit";
import { and, eq } from "drizzle-orm";
import { notifications } from "../database/schema/index.ts";
import {
	aboutSubject,
	isUnsettled,
	type OutsideChannels,
	raiseAlerts,
	settleAlerts,
} from "./alerts.ts";
import { paths } from "./links.ts";
import { deadlineBody, isReading, readingsText } from "./messages.ts";
import { endOfDay } from "./text.ts";

/**
 * Publicação sem prazo claro que ninguém resolveu: lembra na véspera e no dia da data provisória, mesmo
 * que o aviso de chegada já tenha sido lido. Todas ficam num aviso só, que guarda em `subjectState` quais ele
 * lembrou; assim só sai outro quando há algo ainda não lembrado.
 */
const SUBJECT = { type: "readings", id: "pending" } as const;

const isReadingReminder = and(aboutSubject(SUBJECT), isUnsettled);

interface Entry {
	id: string;
	date: CivilDate;
	stage: "before" | "today";
}

const encode = (entries: readonly Entry[]) =>
	entries
		.map(({ id, date, stage }) => `${id}@${date}@${stage}`)
		.sort()
		.join();

const decode = (state: string | null): Entry[] =>
	(state ?? "").split(",").flatMap((part) => {
		const [id, date, stage] = part.split("@");
		return id && date && (stage === "before" || stage === "today")
			? [{ id, date, stage }]
			: [];
	});

/** O que vence no fim de semana ou na segunda é lembrado na sexta. */
function dayBefore(date: CivilDate): CivilDate {
	let day = addDays(date, -1);
	while ([0, 6].includes(weekday(day))) day = addDays(day, -1);
	return day;
}

function entryOf(
	{ id, earliestOn: date }: DeadlineSummary,
	on: CivilDate,
): Entry[] {
	if (date === on) return [{ id, date, stage: "today" }];
	return date > on && dayBefore(date) <= on
		? [{ id, date, stage: "before" }]
		: [];
}

function textOf(entries: readonly Entry[]) {
	const dates = entries.map(({ date }) => date).sort();
	const [first] = entries;
	const [earliest] = dates;
	if (!first || !earliest) return null;
	return {
		...readingsText(entries.length, earliest),
		path: entries.length === 1 ? paths.deadline(first.id) : paths.deadlines,
	};
}

/** Tira dos lembretes o que não espera mais leitura naquela data. Sem nenhuma, o aviso se encerra. */
async function keepReadings(
	tx: Transaction,
	stillWaiting: (entry: Entry) => boolean,
): Promise<void> {
	const shown = await tx
		.select({ id: notifications.id, state: notifications.subjectState })
		.from(notifications)
		.where(isReadingReminder);
	for (const { id, state } of shown) {
		const before = decode(state);
		const left = before.filter(stillWaiting);
		if (left.length === before.length) continue;
		const text = textOf(left);
		const which = eq(notifications.id, id);
		if (!text) {
			await settleAlerts(tx, which);
			continue;
		}
		await tx
			.update(notifications)
			.set({ ...text, subjectState: encode(left) })
			.where(which);
	}
}

/** O prazo `id` mudou; `current` é como ele está agora, ou nulo se não está mais pendente. */
export const refreshReading = (
	tx: Transaction,
	id: string,
	current: DeadlineSummary | null,
) =>
	keepReadings(
		tx,
		(entry) =>
			entry.id !== id ||
			(current !== null &&
				isReading(current) &&
				current.earliestOn === entry.date),
	);

export async function remindReadings(
	uow: Pick<UnitOfWork, "tx">,
	ctx: RequestContext,
	members: readonly Member[],
	pending: readonly DeadlineSummary[],
	options: { available: OutsideChannels; now: Date; on: CivilDate },
): Promise<boolean> {
	const { tx } = uow;
	const readings = new Map(
		pending.filter(isReading).map((item) => [item.id, item]),
	);
	await keepReadings(
		tx,
		({ id, date }) => readings.get(id)?.earliestOn === date,
	);

	const due = [...readings.values()].flatMap((item) =>
		entryOf(item, options.on),
	);
	const shown = await tx
		.select({ state: notifications.subjectState })
		.from(notifications)
		.where(isReadingReminder);
	const reminded = new Set(
		shown.flatMap(({ state }) => decode(state).map((entry) => encode([entry]))),
	);
	const text = textOf(due);
	if (!text || due.every((entry) => reminded.has(encode([entry])))) {
		return false;
	}
	// O aviso novo repete o que ainda está na hora; o anterior fica só com o que não coube nele.
	const included = new Set(due.map(({ id }) => id));
	await keepReadings(tx, ({ id }) => !included.has(id));

	const state = encode(due);
	const [only, ...others] = due.flatMap(({ id }) => readings.get(id) ?? []);
	const last =
		due
			.map(({ date }) => date)
			.sort()
			.at(-1) ?? options.on;
	return raiseAlerts(
		uow,
		ctx,
		members,
		[
			{
				category: "deadline",
				dedupeKey: `readings:${createHash("sha256").update(state).digest("hex").slice(0, 32)}`,
				...text,
				body:
					only && others.length === 0
						? deadlineBody(only)
						: "Confira se há prazo e registre",
				subject: { ...SUBJECT, state },
				expiresAt: endOfDay(last),
			},
		],
		options,
	);
}
