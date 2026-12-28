import type { ModuleDb } from "@rito/db";
import { DrizzleQueryError } from "drizzle-orm";

/** O erro do Drizzle traz os valores gravados na mensagem, e o título do aviso iria parar no log. */
export function withPrivateErrors(db: ModuleDb): ModuleDb {
	const guard = async <T>(work: Promise<T>): Promise<T> => {
		try {
			return await work;
		} catch (error) {
			if (!(error instanceof DrizzleQueryError)) throw error;
			throw new Error(
				`Consulta recusada pelo banco (${codeOf(error.cause) ?? "sem código"}).`,
			);
		}
	};
	return {
		run: (ctx, work) => guard(db.run(ctx, work)),
		runOnce: (ctx, event, handler, work) =>
			guard(db.runOnce(ctx, event, handler, work)),
	};
}

function codeOf(cause: unknown): string | undefined {
	if (typeof cause !== "object" || cause === null || !("code" in cause)) {
		return undefined;
	}
	return typeof cause.code === "string" ? cause.code : undefined;
}
