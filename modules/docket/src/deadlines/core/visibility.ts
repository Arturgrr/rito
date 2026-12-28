import type { CaseSummary, CasesApi } from "@rito/contracts";
import type { UnitOfWork } from "@rito/db";
import { hideTaxIds, type Logger, type RequestContext } from "@rito/module-kit";
import {
	and,
	inArray,
	isNotNull,
	isNull,
	or,
	type SQL,
	sql,
} from "drizzle-orm";
import { deadlines, tasks } from "../../database/schema/index.ts";

/** Casos que quem pediu pode ver. Pessoa vê todos. */
export type Visible = readonly CaseSummary[] | "all";

/**
 * Casos sigilosos somem para o agente. Quem sabe quais são é o módulo de casos, então a lista de casos
 * citados aqui é conferida nele a cada leitura; se ele falhar, o agente não vê nada (o erro sobe).
 */
export async function agentVisibleCases(
	cases: CasesApi,
	ctx: RequestContext,
	run: <T>(work: (uow: UnitOfWork) => Promise<T>) => Promise<T>,
): Promise<Visible> {
	if (ctx.actor.kind !== "agent") return "all";
	const rows = await run(({ tx }) =>
		tx
			.select({ caseId: sql<string>`${deadlines.caseId}`.as("case_id") })
			.from(deadlines)
			.where(isNotNull(deadlines.caseId))
			.union(
				tx
					.select({ caseId: sql<string>`${tasks.caseId}`.as("case_id") })
					.from(tasks)
					.where(isNotNull(tasks.caseId)),
			),
	);
	if (rows.length === 0) return [];
	return cases.getByIds(
		ctx,
		rows.map((row) => row.caseId),
	);
}

export function deadlineVisibility(visible: Visible): SQL | undefined {
	if (visible === "all") return undefined;
	return or(
		isNull(deadlines.caseId),
		inArray(
			deadlines.caseId,
			visible.map((item) => item.id),
		),
	);
}

/**
 * O agente pode ler o conteúdo do prazo, e não só que ele existe e quando vence? Exige que:
 * - a publicação tenha caso: sem ele, ninguém disse se o processo é sigiloso;
 * - o processo ainda esteja nesse caso: ele pode ter acabado de ir para um sigiloso, e o aviso da mudança
 *   ainda não chegou aqui;
 * - publicação secreta seja de processo marcado como sigiloso. Como `cases` só mostra caso sigiloso ao
 *   agente depois de uma pessoa liberar, o caso aparecer aqui prova a liberação.
 */
export function readableDeadline(visible: Visible): SQL<boolean> {
	if (visible === "all") return sql<boolean>`true`;
	const place = sql<string>`${deadlines.caseId}::text || ':' || ${deadlines.cnjNumber}`;
	const places = (onlySealed: boolean) =>
		visible.flatMap((item) =>
			item.proceedings
				.filter(({ sealed }) => sealed || !onlySealed)
				.map(({ cnjNumber }) => `${item.id}:${cnjNumber}`),
		);
	const inCase = (ids: string[]) =>
		and(isNull(deadlines.cnjNumber), inArray(deadlines.caseId, ids));
	const open = or(
		and(isNull(deadlines.caseId), isNull(deadlines.noticeId)),
		inCase(visible.map((item) => item.id)),
		inArray(place, places(false)),
	);
	const released = or(
		inCase(
			visible
				.filter((item) => item.proceedings.some(({ sealed }) => sealed))
				.map((item) => item.id),
		),
		inArray(place, places(true)),
	);
	return sql<boolean>`coalesce(case when ${deadlines.secret} then ${released} else ${open} end, false)`;
}

/** Tarefa ligada a prazo que o agente não pode ler também some. Exige `leftJoin` com `deadlines`. */
export function taskVisibility(visible: Visible): SQL | undefined {
	if (visible === "all") return undefined;
	return and(
		or(
			isNull(tasks.caseId),
			inArray(
				tasks.caseId,
				visible.map((item) => item.id),
			),
		),
		or(isNull(tasks.deadlineId), readableDeadline(visible)),
	);
}

/** Texto livre como quem pediu pode ver: para o agente, sem CPF nem CNPJ. */
export function textFor(ctx: RequestContext) {
	return <Value extends string | null>(text: Value): Value | string =>
		text !== null && ctx.actor.kind === "agent" ? hideTaxIds(text) : text;
}

/** Casos citados na tela. Se o módulo de casos falhar, o prazo aparece mesmo assim, sem o título. */
export async function citedCases(
	cases: CasesApi,
	logger: Logger,
	ctx: RequestContext,
	ids: readonly (string | null)[],
): Promise<Map<string, CaseSummary>> {
	const wanted = [...new Set(ids.filter((id) => id !== null))];
	if (wanted.length === 0) return new Map();
	let found: CaseSummary[] = [];
	try {
		found = await cases.getByIds(ctx, wanted);
	} catch (error) {
		logger.warn({ err: error }, "case details unavailable");
	}
	return new Map(found.map((item) => [item.id, item]));
}
