import type { ModuleDb } from "@rito/db";
import type {
	Actor,
	auditEntryRecorded,
	EventEnvelope,
	RequestContext,
} from "@rito/module-kit";
import type { z } from "zod";
import { AuditEntryRepository } from "../../repositories/audit-entry-repository.ts";

export class RecordAuditEntryUseCase {
	/** Marca o evento já tratado. Não renomeie. */
	readonly handler = "store-entry";
	readonly #db: ModuleDb;

	constructor(deps: { db: ModuleDb }) {
		this.#db = deps.db;
	}

	async execute(
		ctx: RequestContext,
		event: EventEnvelope<z.output<(typeof auditEntryRecorded)["schema"]>>,
	): Promise<void> {
		await this.#db.runOnce(ctx, event, this.handler, ({ tx }) =>
			new AuditEntryRepository(tx).add({
				...event.payload,
				...actorColumns(event.actor),
				id: event.id,
				tenantId: ctx.tenantId,
				occurredAt: new Date(event.occurredAt),
			}),
		);
	}
}

function actorColumns(actor: Actor) {
	if (actor.kind === "system") {
		return { actorKind: actor.kind, systemJob: actor.job };
	}
	return {
		actorKind: actor.kind,
		actorUserId: actor.userId,
		agentClientId: actor.kind === "agent" ? actor.clientId : null,
	};
}
