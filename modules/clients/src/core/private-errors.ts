import type { ModuleDb } from "@rito/db";
import { AppError } from "@rito/module-kit";
import { DrizzleQueryError } from "drizzle-orm";

/**
 * O erro de consulta do Drizzle traz os valores gravados na mensagem, e ela iria para o log com CPF e
 * endereço. Aqui sobra só o código do PostgreSQL e o nome da restrição.
 */
export function withPrivateErrors(db: ModuleDb): ModuleDb["run"] {
	return async (ctx, work) => {
		try {
			return await db.run(ctx, work);
		} catch (error) {
			if (!(error instanceof DrizzleQueryError)) throw error;
			const { code, constraint } = postgresError(error.cause);
			if (code === "23505" && constraint === "clients_tenant_document_uq") {
				throw duplicateDocument();
			}
			throw new Error(
				`Consulta recusada pelo banco (${code ?? "sem código"}, ${constraint ?? "sem restrição"}).`,
			);
		}
	};
}

export function duplicateDocument(existing?: { id: string }): AppError {
	return new AppError(
		"conflict",
		"Já existe um cliente com este CPF ou CNPJ. Procure também nos arquivados.",
		existing && { clientId: existing.id },
	);
}

function postgresError(cause: unknown): { code?: string; constraint?: string } {
	if (typeof cause !== "object" || cause === null) return {};
	return {
		code:
			"code" in cause && typeof cause.code === "string"
				? cause.code
				: undefined,
		constraint:
			"constraint" in cause && typeof cause.constraint === "string"
				? cause.constraint
				: undefined,
	};
}
