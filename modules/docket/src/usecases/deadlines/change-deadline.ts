import type { CasesApi } from "@rito/contracts";
import type { ModuleDb, UnitOfWork } from "@rito/db";
import {
	AppError,
	actorUserId,
	type Logger,
	notFound,
	type RequestContext,
} from "@rito/module-kit";
import { CourtClosureRepository } from "../../repositories/court-closure-repository.ts";
import { DeadlineHistoryRepository } from "../../repositories/deadline-history-repository.ts";
import {
	type DeadlineRecord,
	DeadlineRepository,
	type DeadlineStatus,
	type NewDeadlineRecord,
} from "../../repositories/deadline-repository.ts";
import { changesBetween } from "./deadline-changes.ts";
import { type DeadlineView, toOwnDeadlineView } from "./deadline-views.ts";
import type { SyncDeadlineCasesUseCase } from "./syncDeadlineCases-usecase.ts";
import { nameOf } from "./text.ts";

export interface ChangeDeadlineDeps {
	db: ModuleDb;
	cases: CasesApi;
	logger: Logger;
}

/** Toda alteração passa por aqui: confere a versão e o estado, grava o histórico e a trilha. */
export async function changeDeadline(
	deps: ChangeDeadlineDeps,
	ctx: RequestContext,
	id: string,
	options: {
		version: number;
		from: DeadlineStatus[];
		action: "confirmed" | "edited" | "completed" | "dismissed" | "reopened";
		reason?: string | null;
		set(
			current: DeadlineRecord,
			closures: CourtClosureRepository,
		): Partial<NewDeadlineRecord> | Promise<Partial<NewDeadlineRecord>>;
		summary(row: DeadlineRecord): string;
		after(
			row: DeadlineRecord,
			uow: UnitOfWork,
			before: DeadlineRecord,
		): Promise<void>;
	},
): Promise<DeadlineView> {
	const row = await deps.db.run(ctx, async (uow) => {
		const { tx, audit } = uow;
		const deadlines = new DeadlineRepository(tx);
		const current = await deadlines.findById(id);
		if (!current) throw notFound("Prazo");
		if (current.version !== options.version) throw changedMeanwhile();
		if (!options.from.includes(current.status)) {
			throw new AppError("conflict", wrongStatus(current.status), {
				status: current.status,
			});
		}
		const updated = await deadlines.updateIfUnchanged(
			id,
			{ version: options.version, status: options.from },
			await options.set(current, new CourtClosureRepository(tx)),
		);
		if (!updated) throw changedMeanwhile();
		await new DeadlineHistoryRepository(tx).add({
			tenantId: ctx.tenantId,
			deadlineId: id,
			action: options.action,
			actorKind: ctx.actor.kind,
			actorUserId: actorUserId(ctx),
			changes: changesBetween(current, updated),
			reason: options.reason ?? null,
		});
		await options.after(updated, uow, current);
		await audit({
			action: `deadline.${options.action}`,
			entityType: "deadline",
			entityId: id,
			summary: `${options.summary(updated)}: ${nameOf(updated)}.`,
		});
		return updated;
	});
	return toOwnDeadlineView(deps, ctx, row);
}

/** O caso novo pode ser penal, e aí a data muda. Se `cases` falhar, a rotina periódica refaz. */
export async function recheckCase(
	deps: ChangeDeadlineDeps & { syncDeadlineCases: SyncDeadlineCasesUseCase },
	ctx: RequestContext,
	view: DeadlineView,
): Promise<DeadlineView> {
	try {
		await deps.syncDeadlineCases.execute(ctx, { deadlineId: view.id });
	} catch (error) {
		deps.logger.warn({ err: error }, "case check after change failed");
		return view;
	}
	const row = await deps.db.run(ctx, ({ tx }) =>
		new DeadlineRepository(tx).findById(view.id),
	);
	return row ? toOwnDeadlineView(deps, ctx, row) : view;
}

function changedMeanwhile(): AppError {
	return new AppError(
		"conflict",
		"Este prazo mudou enquanto você olhava. Atualize a tela e confira antes de continuar.",
	);
}

function wrongStatus(status: DeadlineStatus): string {
	switch (status) {
		case "proposed":
			return "Este prazo ainda não foi confirmado. Confirme a data antes.";
		case "open":
			return "Este prazo já está confirmado e em aberto.";
		case "done":
			return "Este prazo já foi cumprido.";
		case "dismissed":
			return "Este prazo foi dispensado.";
	}
}
