import type { ModuleDb } from "@rito/db";
import { DrizzleQueryError } from "drizzle-orm";

export class DatabaseError extends Error {
	override name = "DatabaseError";
	readonly constraint: string | undefined;

	constructor(code: string | undefined, constraint: string | undefined) {
		super(
			`Consulta recusada pelo banco (${code ?? "sem código"}, ${constraint ?? "sem restrição"}).`,
		);
		this.constraint = constraint;
	}
}

/** O erro do Drizzle traz os valores gravados na mensagem, e o texto da peça iria parar no log. */
export function withPrivateErrors(db: ModuleDb): ModuleDb["run"] {
	return async (ctx, work) => {
		try {
			return await db.run(ctx, work);
		} catch (error) {
			if (!(error instanceof DrizzleQueryError)) throw error;
			throw new DatabaseError(
				textOf(error.cause, "code"),
				textOf(error.cause, "constraint"),
			);
		}
	};
}

function textOf(cause: unknown, key: string): string | undefined {
	if (typeof cause !== "object" || cause === null) return undefined;
	const value: unknown = Reflect.get(cause, key);
	return typeof value === "string" ? value : undefined;
}
