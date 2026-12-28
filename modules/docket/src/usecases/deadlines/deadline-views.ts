import type { CaseSummary, CasesApi } from "@rito/contracts";
import {
	type CivilDate,
	type Logger,
	type RequestContext,
	today,
} from "@rito/module-kit";
import {
	type DeadlineRecord,
	type DeadlineStatus,
	PENDING,
	type ReadableDeadline,
} from "../../repositories/deadline-repository.ts";
import type { Alternative } from "./deadline-calculation.ts";
import { isReplaced } from "./notice-reading/notice-term.ts";
import { formatDate } from "./text.ts";
import { citedCases, textFor } from "./visibility.ts";

/**
 * De onde veio o vencimento. `calculated`: conta de dias, que está em `calculation`. `hours`: prazo em
 * horas; só o dia mais cedo. `provisional`: sem prazo claro, só para a publicação não passar em branco.
 * `notice`: a data está escrita na publicação, ou é contada para trás de um ato. `typed`: digitada.
 */
export const dateBasis = [
	"calculated",
	"hours",
	"provisional",
	"notice",
	"typed",
] as const;
export type DateBasis = (typeof dateBasis)[number];

export interface DeadlineView {
	id: string;
	title: string;
	notes: string | null;
	status: DeadlineStatus;
	dueOn: CivilDate;
	/** A mais cedo das datas possíveis enquanto ninguém confirma; depois, igual a `dueOn`. */
	earliestOn: CivilDate;
	/** Publicação sem prazo claro, com data provisória, que ninguém leu ainda. */
	needsReading: boolean;
	computedDueOn: CivilDate | null;
	overdue: boolean;
	warnings: string[];
	basis: DateBasis;
	/** Nulo se a data não veio de conta. */
	officialCalendar: boolean | null;
	/** A outra data possível, quando a regra depende do caso (úteis ou corridos, recesso). */
	alternative: Alternative | null;
	excerpt: string | null;
	caseId: string | null;
	caseTitle: string | null;
	noticeId: string | null;
	/** Da publicação; em prazo criado à mão, do processo do caso, quando ele só tem um. */
	cnjNumber: string | null;
	courtCode: string | null;
	createdByKind: "user" | "agent" | "system";
	createdByUserId: string | null;
	confirmedAt: string | null;
	closedAt: string | null;
	closingNote: string | null;
	version: number;
	createdAt: string;
}

export async function toDeadlineViews(
	deps: { cases: CasesApi; logger: Logger },
	ctx: RequestContext,
	rows: readonly ReadableDeadline[],
): Promise<DeadlineView[]> {
	const cited = await citedCases(
		deps,
		ctx,
		rows.map((row) => row.caseId),
	);
	return rows.map((row) => toDeadlineView(ctx, row, cited));
}

/** Prazo que quem pediu acabou de gravar: pessoa, ou agente em caso que ele já podia ver. */
export async function toOwnDeadlineView(
	deps: { cases: CasesApi; logger: Logger },
	ctx: RequestContext,
	row: DeadlineRecord,
): Promise<DeadlineView> {
	const [view] = await toDeadlineViews(deps, ctx, [{ ...row, readable: true }]);
	if (!view) throw new Error("deadline view failed");
	return view;
}

function basisOf(row: DeadlineRecord): DateBasis {
	const kind = row.calculation && (row.calculation.term?.kind ?? "days");
	if (kind === "days") return "calculated";
	if (kind === "provisional" && !isReplaced(row)) return kind;
	if (kind === "hours" && row.dueOn === row.calculation?.result.dueOn) {
		return kind;
	}
	return row.createdByKind === "system" && row.dueOn === row.computedDueOn
		? "notice"
		: "typed";
}

export function toDeadlineView(
	ctx: RequestContext,
	row: ReadableDeadline,
	cited: Map<string, CaseSummary>,
): DeadlineView {
	const masked = !row.readable;
	const show = textFor(ctx);
	const computed = row.calculation?.result;
	const replaced = isReplaced(row);
	const found = row.caseId && !masked ? cited.get(row.caseId) : undefined;
	const [proceeding, ...others] = found?.proceedings ?? [];
	const only =
		row.noticeId === null && others.length === 0 ? proceeding : undefined;
	const warnings = [
		...row.warnings,
		...(replaced ? [] : (computed?.warnings ?? [])),
	];
	if (computed && !replaced && row.dueOn > computed.dueOn) {
		warnings.unshift(
			`O vencimento escolhido (${formatDate(row.dueOn)}) é DEPOIS do calculado (${formatDate(computed.dueOn)}).`,
		);
	}
	return {
		id: row.id,
		title: masked ? "Publicação com conteúdo reservado" : show(row.title),
		notes: masked ? null : show(row.notes),
		status: row.status,
		dueOn: row.dueOn,
		earliestOn: row.earliestOn,
		needsReading: row.needsReading,
		computedDueOn: row.computedDueOn,
		overdue: PENDING.includes(row.status) && row.earliestOn < today(),
		warnings: masked
			? [
					"O conteúdo não aparece para agentes. Abra o Rito para ver e confirmar.",
				]
			: warnings.map(show),
		basis: basisOf(row),
		officialCalendar: computed?.officialCalendar ?? null,
		alternative:
			masked || row.dateSettled ? null : (computed?.alternative ?? null),
		excerpt: masked ? null : show(row.excerpt),
		caseId: masked ? null : row.caseId,
		caseTitle: show(found?.title ?? null),
		noticeId: masked ? null : row.noticeId,
		cnjNumber: masked ? null : (row.cnjNumber ?? only?.cnjNumber ?? null),
		courtCode: masked
			? null
			: (row.courtCode ??
				only?.courtCode ??
				row.calculation?.input.courtCode ??
				null),
		createdByKind: row.createdByKind,
		createdByUserId: row.createdByUserId,
		confirmedAt: row.confirmedAt?.toISOString() ?? null,
		closedAt: row.closedAt?.toISOString() ?? null,
		closingNote: masked ? null : show(row.closingNote),
		version: row.version,
		createdAt: row.createdAt.toISOString(),
	};
}
