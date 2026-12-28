import type { SyncStatus } from "@rito/contracts";
import { daysBetween, today } from "@rito/module-kit";
import type {
	AutomaticSource,
	datajudSnapshots,
	syncCursors,
	syncProblems,
} from "../persistence/schema.ts";

export type Cursor = typeof syncCursors.$inferSelect;
export type Problem = typeof syncProblems.$inferSelect;
export type Snapshot = typeof datajudSnapshots.$inferSelect;
type Status = SyncStatus["status"];

const HOUR = 3_600_000;

/** De quanto em quanto tempo cada alvo é consultado, e quando a falta de sucesso vira atraso. */
export function scheduleOf(cursor: Pick<Cursor, "source" | "targetKind">) {
	if (cursor.source === "datajud") {
		return { everyMs: 24 * HOUR, lateAfterMs: 50 * HOUR };
	}
	return cursor.targetKind === "oab"
		? { everyMs: 6 * HOUR, lateAfterMs: 13 * HOUR }
		: { everyMs: 12 * HOUR, lateAfterMs: 26 * HOUR };
}

/** Falha mais curta que isto não vira aviso: o DJEN costuma sair do ar por alguns minutos. */
export const ALERT_AFTER_MS: Record<AutomaticSource, number> = {
	djen: 2 * HOUR,
	datajud: 24 * HOUR,
};

export interface TargetStatus {
	status: Status;
	/** Desde quando não dá para confiar neste alvo. */
	since: Date | null;
}

export function targetStatus(cursor: Cursor, now: Date): TargetStatus {
	if (cursor.failingSince) {
		return { status: "failing", since: cursor.failingSince };
	}
	const reference = Math.max(
		cursor.activeSince.getTime(),
		cursor.lastSuccessAt?.getTime() ?? 0,
	);
	const lateAt = reference + scheduleOf(cursor).lateAfterMs;
	if (now.getTime() >= lateAt)
		return { status: "late", since: new Date(lateAt) };
	return { status: cursor.lastSuccessAt ? "ok" : "never_ran", since: null };
}

export interface SourceStatus extends SyncStatus {
	source: AutomaticSource;
	since: Date | null;
	/** Vale avisar: já passou da tolerância. */
	alarming: boolean;
	/** Tudo consultado, ou nada a consultar. Só então um aviso aberto se encerra. */
	settled: boolean;
}

export interface SourceSnapshot {
	source: AutomaticSource;
	/** `null` se a fonte está em uso; senão, o motivo de estar desligada. */
	disabled: string | null;
	cursors: readonly Cursor[];
	/** Alvos cadastrados que a rotina ainda nem conheceu. */
	missingTargets: number;
	problems: readonly Problem[];
	snapshots: readonly Snapshot[];
}

/** Situação de uma fonte: vale a do pior alvo, porque um só sem consulta já esconde publicação. */
export function sourceStatus(input: SourceSnapshot, now: Date): SourceStatus {
	const { source, cursors, problems } = input;
	const base = {
		source,
		lastSuccessAt: null,
		since: null,
		alarming: false,
		settled: true,
	};
	if (input.disabled) {
		return { ...base, status: "never_ran", detail: input.disabled };
	}
	const total = cursors.length + input.missingTargets;
	if (total === 0 && problems.length === 0) {
		return {
			...base,
			status: "never_ran",
			detail:
				source === "djen"
					? "Nada para consultar: cadastre a OAB ou um processo."
					: "Nenhum processo monitorado em tribunal que está no DataJud.",
		};
	}
	const targets = cursors.map((cursor) => ({
		cursor,
		...targetStatus(cursor, now),
	}));
	const of = (status: Status) =>
		targets.filter((target) => target.status === status);
	const failing = of("failing");
	const late = of("late");
	const pending = of("never_ran").length + input.missingTargets;
	const successes = cursors.map((cursor) => cursor.lastSuccessAt);
	const complete = input.missingTargets === 0 && !successes.includes(null);
	// A mais antiga: até ali, tudo foi consultado.
	const oldest = complete ? earliest(successes) : null;
	const since = earliest([
		...failing.map((target) => target.since),
		...late.map((target) => target.since),
		...problems.map((problem) => problem.foundAt),
	]);

	const details: string[] = [];
	if (failing.length > 0) {
		details.push(
			`${failing.length} de ${total} consultas com falha. ${failing[0]?.cursor.lastError ?? ""}`.trim(),
		);
	}
	if (problems.length > 0) {
		details.push(
			`${problems.length} registro(s) que o Rito não conseguiu ler. Confira no site do tribunal.`,
		);
	}
	if (late.length > 0) {
		details.push(`${late.length} de ${total} consultas atrasadas.`);
	}
	if (pending > 0) {
		details.push(`${pending} de ${total} ainda não consultadas.`);
	}
	if (source === "datajud") details.push(datajudAge(input.snapshots, now));

	const status: Status =
		failing.length > 0 || problems.length > 0
			? "failing"
			: late.length > 0
				? "late"
				: pending > 0
					? "never_ran"
					: "ok";
	const waited = since ? now.getTime() - since.getTime() : 0;
	return {
		source,
		status,
		lastSuccessAt: oldest?.toISOString() ?? null,
		detail: details.join(" ") || null,
		since,
		settled: status === "ok",
		// O atraso já tem a tolerância embutida no horário em que começa.
		alarming:
			late.length > 0 || (since !== null && waited >= ALERT_AFTER_MS[source]),
	};
}

function datajudAge(snapshots: readonly Snapshot[], now: Date): string {
	const updates = snapshots.flatMap((snapshot) =>
		snapshot.sourceUpdatedAt ? [snapshot.sourceUpdatedAt.getTime()] : [],
	);
	if (updates.length === 0) {
		return "O DataJud ainda não informou dados dos processos; ele é só complemento do DJEN.";
	}
	const latest = today(new Date(Math.max(...updates)));
	const [year, month, day] = latest.split("-");
	return `O dado mais novo do DataJud é de ${day}/${month}/${year} (${daysBetween(latest, today(now))} dias atrás); ele é só complemento do DJEN.`;
}

function earliest(dates: readonly (Date | null)[]): Date | null {
	const times = dates.flatMap((date) => (date ? [date.getTime()] : []));
	return times.length > 0 ? new Date(Math.min(...times)) : null;
}
