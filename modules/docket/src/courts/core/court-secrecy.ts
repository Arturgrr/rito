import type { CasesApi } from "@rito/contracts";
import type { ModuleDb } from "@rito/db";
import {
	type Logger,
	type RequestContext,
	systemContext,
} from "@rito/module-kit";
import { and, eq, isNotNull, isNull } from "drizzle-orm";
import { notices } from "../../database/schema/index.ts";
import type { Clock } from "./clock.ts";

export type CourtSecrecy = ReturnType<typeof createCourtSecrecy>;

/** Leva ao módulo de casos o segredo de justiça que o tribunal indicou, para o caso sumir dos agentes. */
export function createCourtSecrecy(input: {
	db: ModuleDb;
	cases: CasesApi;
	clock: Clock;
	logger: Logger;
}) {
	const { db, cases, clock, logger } = input;

	/**
	 * Processo que já está fechado não é fechado de novo: isso cancelaria a liberação que uma pessoa deu
	 * sabendo do segredo.
	 */
	async function close(
		ctx: RequestContext,
		proceeding: { id: string; sealed: boolean },
	): Promise<void> {
		if (proceeding.sealed) return;
		await cases.markProceedingSealed(
			systemContext(ctx.tenantId, "courts.secrecy"),
			proceeding.id,
		);
	}

	return {
		close,

		/** Como `close`, mas a falha não derruba quem chama: `reportPending` tenta de novo. */
		async tryClose(
			ctx: RequestContext,
			proceeding: { id: string; sealed: boolean },
		): Promise<boolean> {
			try {
				await close(ctx, proceeding);
				return true;
			} catch (error) {
				logger.error({ err: error }, "could not seal proceeding");
				return false;
			}
		},

		/**
		 * Publicações em segredo cujo processo ainda não foi fechado: vínculo feito depois, ou falha
		 * anterior. Cada publicação conta uma vez, para não desfazer uma decisão posterior da pessoa.
		 */
		async reportPending(ctx: RequestContext): Promise<void> {
			const system = systemContext(ctx.tenantId, "courts.secrecy");
			const pending = await db.run(system, ({ tx }) =>
				tx
					.selectDistinct({
						proceedingId: notices.proceedingId,
						caseId: notices.caseId,
					})
					.from(notices)
					.where(
						and(
							eq(notices.secret, true),
							isNull(notices.sealReportedAt),
							isNotNull(notices.proceedingId),
						),
					),
			);
			for (const { proceedingId, caseId } of pending) {
				if (!proceedingId || !caseId) continue;
				try {
					const [owner] = await cases.getByIds(system, [caseId]);
					const proceeding = owner?.proceedings.find(
						({ id }) => id === proceedingId,
					);
					// Mudou de caso: o vínculo novo chega pelo evento e ela volta para esta lista.
					if (!proceeding) continue;
					await close(system, proceeding);
					await db.run(system, ({ tx }) =>
						tx
							.update(notices)
							.set({ sealReportedAt: clock.now() })
							.where(
								and(
									eq(notices.proceedingId, proceedingId),
									eq(notices.secret, true),
									isNull(notices.sealReportedAt),
								),
							),
					);
				} catch (error) {
					logger.error({ err: error }, "could not seal proceeding");
				}
			}
		},
	};
}
