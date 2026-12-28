import { expect, test } from "vitest";
import { z } from "zod";
import { envBoolean, parseEnv } from "./index.ts";

test("string vazia conta como ausente", () => {
	const schema = z.object({ A: z.string().default("padrao") });
	expect(parseEnv(schema, { A: "" })).toEqual({ A: "padrao" });
});

test("o erro cita o nome da variável e nunca o valor", () => {
	const schema = z.object({ SENHA: z.string().min(32) });
	try {
		parseEnv(schema, { SENHA: "segredo-curto" });
		expect.unreachable();
	} catch (error) {
		expect(String(error)).toContain("SENHA");
		expect(String(error)).not.toContain("segredo-curto");
	}
});

test("'false' vira false", () => {
	expect(envBoolean.parse("false")).toBe(false);
});
