import type { ModuleDb } from "@rito/db";
import { DrizzleQueryError } from "drizzle-orm";

/** O erro cru do Drizzle traz os valores gravados: caso em segredo de justiça iria parar no log. */
export function withPrivateErrors(db: ModuleDb): ModuleDb["run"] {
	return async (ctx, work) => {
		try {
			return await db.run(ctx, work);
		} catch (error) {
			if (!(error instanceof DrizzleQueryError)) throw error;
			const { cause } = error;
			const code = cause && "code" in cause ? cause.code : "sem código";
			throw new Error(`Consulta recusada pelo banco (${code}).`);
		}
	};
}
