import type { z } from "zod";
import type { Actor } from "./context.ts";

/** Contrato de evento entre módulos. O nome segue `modulo.fato_no_passado`. */
export interface EventDefinition<Schema extends z.ZodType = z.ZodType> {
	readonly name: string;
	readonly schema: Schema;
}

export function defineEvent<Schema extends z.ZodType>(
	name: `${string}.${string}`,
	schema: Schema,
): EventDefinition<Schema> {
	return { name, schema };
}

export interface EventEnvelope<Payload = unknown> {
	readonly id: string;
	readonly name: string;
	readonly tenantId: string;
	readonly occurredAt: string;
	readonly actor: Actor;
	readonly payload: Payload;
}
