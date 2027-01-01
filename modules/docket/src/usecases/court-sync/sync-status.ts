import type { SyncStatus } from "@rito/contracts";
import { addDays, type CivilDate, daysBetween, today } from "@rito/module-kit";
import type { DatajudSnapshotRecord } from "../../repositories/datajud-snapshot-repository.ts";
import type { AlertCause } from "../../repositories/source-alert-repository.ts";
import type {
	AutomaticSource,
	SyncCursorRecord,
} from "../../repositories/sync-cursor-repository.ts";
import type { SyncProblemRecord } from "../../repositories/sync-problem-repository.ts";

type Status = SyncStatus["status"];

const HOUR = 3_600_000;

/** De quanto em quanto tempo cada alvo é consultado, e quando a falta de sucesso vira atraso. */
export function scheduleOf(
	cursor: Pick<SyncCursorRecord, "source" | "targetKind">,
) {
	if (cursor.source === "datajud") {
		return { everyMs: 24 * HOUR, lateAfterMs: 50 * HOUR };
	}
	return cursor.targetKind === "oab"
		? { everyMs: 6 * HOUR, lateAfterMs: 13 * HOUR }
		: { everyMs: 12 * HOUR, lateAfterMs: 26 * HOUR };
}

/** Leu tudo menos os dias que o tribunal não entrega: a consulta em si funciona. */
const isOnlyStuck = (cursor: SyncCursorRecord) =>
	cursor.failures === 0 && cursor.stuckDays.length > 0;

/** Último dia até onde não falta nenhum: para antes do primeiro dia que o tribunal não entregou. */
export function readThrough(cursor: SyncCursorRecord): CivilDate | null {
	const { coveredFrom, coveredThrough, stuckDays } = cursor;
	const [firstStuck] = stuckDays.toSorted();
	if (!coveredThrough || !firstStuck || firstStuck > coveredThrough) {
		return coveredThrough;
	}
	const before = addDays(firstStuck, -1);
	return coveredFrom && before < coveredFrom ? null : before;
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

export function targetStatus(
	cursor: SyncCursorRecord,
	now: Date,
): TargetStatus {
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

/** Um motivo para não confiar na fonte. */
export interface Cause {
	cause: AlertCause;
	since: Date;
	/** Quando cada alvo ou registro com este motivo passa da tolerância. */
	alarmsAt: Date[];
}

export interface SourceStatus extends SyncStatus {
	source: AutomaticSource;
	/** Do mais grave para o menos grave. */
	causes: Cause[];
	/** Tudo consultado, ou nada a consultar. Só então um aviso aberto se encerra. */
	settled: boolean;
}

/** O que o DJEN cobre: só a consulta pela OAB acha processo ainda não cadastrado. */
export type Coverage = "oab" | "proceedings_only" | "none";

export interface SourceSnapshot {
	source: AutomaticSource;
	/** `null` se a fonte está em uso; senão, o motivo de estar desligada. */
	disabled: string | null;
	/** Outro módulo falhou ao dizer o que consultar: pode haver alvo que o Rito nem conhece. */
	unlisted: boolean;
	coverage: Coverage;
	cursors: readonly SyncCursorRecord[];
	/** Alvos cadastrados que a rotina ainda nem conheceu. */
	missingTargets: number;
	problems: readonly SyncProblemRecord[];
	snapshots: readonly DatajudSnapshotRecord[];
}

interface Broken {
	cursor: SyncCursorRecord;
	since: Date;
	alarmsAt: Date;
}

/** Situação de uma fonte: vale a do pior alvo, porque um só sem consulta já esconde publicação. */
export function sourceStatus(input: SourceSnapshot, now: Date): SourceStatus {
	const { source, cursors, problems } = input;
	if (input.disabled) {
		return {
			source,
			status: "never_ran",
			lastSuccessAt: null,
			detail: input.disabled,
			causes: [],
			settled: true,
		};
	}
	const total = cursors.length + input.missingTargets;
	const targets = cursors.map((cursor) => ({
		cursor,
		...targetStatus(cursor, now),
	}));
	const broken = targets.flatMap(({ cursor, status, since }): Broken[] =>
		since
			? [
					{
						cursor,
						since,
						// O atraso já tem a tolerância embutida no horário em que começa.
						alarmsAt: status === "late" ? since : afterTolerance(source, since),
					},
				]
			: [],
	);
	const failing = targets.filter((target) => target.status === "failing");
	const late = broken.length - failing.length;
	const pending =
		total - targets.filter(({ cursor }) => cursor.lastSuccessAt).length;
	const causes = causesOf(input, broken, now);

	const details: string[] = [];
	if (input.unlisted) {
		details.push(
			"O Rito não conseguiu saber quais OABs e processos consultar. Pode faltar algum.",
		);
	}
	if (failing.length > 0) {
		details.push(
			`${failing.length} de ${total} consultas com falha. ${failing[0]?.cursor.lastError ?? ""}`.trim(),
		);
	}
	if (problems.length > 0) {
		details.push(
			`${problems.length} registro(s) para conferir à mão no site do tribunal.`,
		);
	}
	if (late > 0) details.push(`${late} de ${total} consultas atrasadas.`);
	const waiting = targets.filter(({ status }) => status === "never_ran");
	const unread = waiting.length + input.missingTargets;
	if (unread > 0) {
		details.push(
			unread === 1
				? "Falta consultar 1."
				: `Faltam consultar ${unread} de ${total}.`,
		);
	}
	const withoutOab = source === "djen" && input.coverage !== "oab";
	if (total === 0) {
		details.push(
			source === "djen"
				? "Nada para consultar: cadastre a OAB ou um processo."
				: "Nenhum processo monitorado em tribunal que está no DataJud.",
		);
	} else if (withoutOab) {
		details.push(
			"Nenhuma OAB cadastrada: só os processos cadastrados são consultados, e publicação de outro processo não aparece.",
		);
	}
	if (source === "datajud" && total > 0) {
		details.push(datajudAge(input.snapshots, now));
	}

	const status: Status =
		input.unlisted || failing.length > 0 || problems.length > 0
			? "failing"
			: late > 0
				? "late"
				: pending > 0 || total === 0 || withoutOab
					? "never_ran"
					: "ok";
	return {
		source,
		status,
		// A mais antiga: até ali, tudo foi consultado.
		lastSuccessAt:
			pending === 0
				? (earliest(
						cursors.map((cursor) => cursor.lastSuccessAt),
					)?.toISOString() ?? null)
				: null,
		detail: details.join(" ") || null,
		causes,
		settled: causes.length === 0 && pending === 0,
	};
}

const afterTolerance = (source: AutomaticSource, since: Date) =>
	new Date(since.getTime() + ALERT_AFTER_MS[source]);

function causesOf(
	{ source, cursors, problems, unlisted }: SourceSnapshot,
	broken: readonly Broken[],
	now: Date,
): Cause[] {
	const causes: Cause[] = [];
	const add = (
		cause: AlertCause,
		items: readonly { since: Date; alarmsAt: Date }[],
	) => {
		const since = earliest(items.map((item) => item.since));
		if (since) {
			causes.push({ cause, since, alarmsAt: items.map((i) => i.alarmsAt) });
		}
	};
	const everything = totalFailure(cursors, broken);
	if (everything) add("all", [everything]);
	const ofKind = (kind: SyncCursorRecord["targetKind"]) =>
		broken.filter(({ cursor }) => cursor.targetKind === kind);
	add("oab", ofKind("oab"));
	if (unlisted) {
		add("unlisted", [{ since: now, alarmsAt: afterTolerance(source, now) }]);
	}
	add("partial", ofKind("proceeding"));
	add(
		"to_check",
		problems.map(({ foundAt }) => ({
			since: foundAt,
			alarmsAt: afterTolerance(source, foundAt),
		})),
	);
	return causes;
}

/**
 * A fonte inteira parou: todos os alvos estão mal, ou a fonte está fora do ar e nenhuma consulta deu certo
 * desde então. O segundo caso percebe a queda antes de chegar a hora de consultar todos. Um processo sozinho com
 * erro 500 não basta.
 */
function totalFailure(
	cursors: readonly SyncCursorRecord[],
	broken: readonly Broken[],
): Broken | null {
	const candidates: Broken[] = [];
	const stopped = broken.filter(({ cursor }) => !isOnlyStuck(cursor));
	const bySince = stopped.toSorted((a, b) => +a.since - +b.since);
	const last = bySince.at(-1);
	// Com um alvo só, falha que é dele diz mais do que "tudo parou".
	const several = cursors.length > 1 || last?.cursor.outage === true;
	if (last && several && stopped.length === cursors.length) {
		candidates.push(last);
	}
	const newestSuccess = Math.max(
		0,
		...cursors.map((cursor) => cursor.lastSuccessAt?.getTime() ?? 0),
	);
	const down = bySince.filter(
		({ cursor, since }) => cursor.outage && since.getTime() > newestSuccess,
	);
	const [first] = down;
	if (first && (down.length > 1 || first.cursor.targetKind === "oab")) {
		candidates.push(first);
	}
	return candidates.toSorted((a, b) => +a.since - +b.since)[0] ?? null;
}

function datajudAge(
	snapshots: readonly DatajudSnapshotRecord[],
	now: Date,
): string {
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

export const toSyncStatus = ({
	source,
	status,
	lastSuccessAt,
	detail,
}: SourceStatus): SyncStatus => ({ source, status, lastSuccessAt, detail });

export const sourceLabel = (source: AutomaticSource) =>
	source === "djen" ? "DJEN" : "DataJud";
