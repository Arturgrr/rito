import type { RequestContext } from "@rito/module-kit";
import type { MovementRecord } from "../../repositories/movement-repository.ts";
import { textFor } from "../text.ts";

export function toMovement(ctx: RequestContext, row: MovementRecord) {
	const text = textFor(ctx);
	return {
		id: row.id,
		proceedingId: row.proceedingId,
		source: row.source,
		occurredAt: row.occurredAt.toISOString(),
		code: row.code,
		title: text.show(row.title),
		detail: text.showNullable(row.detail),
	};
}
