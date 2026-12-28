import { expect, test } from "vitest";
import { checkCnj } from "./-cnj.ts";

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
