import { expect, test } from "vitest";
import { checkCnj, courtOfCnj } from "./-cnj.ts";

test("confere o número na hora, com ou sem pontuação", () => {
	expect(checkCnj("0000001-65.2026.8.13.0024")).toBe("ok");
	expect(checkCnj("00000016520268130024")).toBe("ok");
	expect(checkCnj("0000001-66.2026.8.13.0024")).toBe("wrong_digit");
	expect(checkCnj("0000010-65.2026.8.13.0024")).toBe("wrong_digit");
});

test("número pela metade ou com sobra", () => {
	expect(checkCnj("0000001-65.2026")).toBe("incomplete");
	expect(checkCnj("0000001-65.2026.8.13.00244")).toBe("too_long");
});

test("o tribunal sai do próprio número", () => {
	expect(courtOfCnj("0000001-65.2026.8.13.0024")).toBe("TJMG");
	expect(courtOfCnj("0000002-50.2026.5.03.0001")).toBe("TRT3");
	expect(courtOfCnj("0000003-84.2026.4.06.3800")).toBe("TRF6");
	expect(courtOfCnj("0000001-65.2026")).toBeNull();
	// Dígito certo, tribunal que não existe: a API também recusa.
	expect(checkCnj("0000001-38.2026.4.07.0001")).toBe("unknown_court");
});
