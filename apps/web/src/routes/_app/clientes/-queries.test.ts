import { expect, test } from "vitest";
import { ApiError } from "@/lib/api.ts";
import { duplicatedClientId, fieldError } from "./-queries.ts";

const id = "01a2ba14-990b-79d3-9333-b6861c1ecf97";

test("documento repetido leva ao cadastro que já existe", () => {
	const conflict = (details: Record<string, unknown> | null) =>
		new ApiError({
			code: "conflict",
			message: "Já existe.",
			status: 409,
			details,
		});
	expect(duplicatedClientId(conflict({ clientId: id }))).toBe(id);
	expect(duplicatedClientId(conflict(null))).toBeNull();
	expect(duplicatedClientId(new Error("x"))).toBeNull();
});

test("mensagem da API sobre o campo", () => {
	const error = new ApiError({
		code: "invalid_input",
		message: "CPF inválido.",
		status: 400,
		details: { fields: [{ path: "/document", message: "CPF inválido." }] },
	});
	expect(fieldError(error, "/document")).toBe("CPF inválido.");
	expect(fieldError(error, "/name")).toBeUndefined();
});
