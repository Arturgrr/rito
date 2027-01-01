import { expect, test } from "vitest";
import {
	formatCnj,
	formatDocument,
	formatInstant,
	formatMoney,
	parseMoney,
} from "./format.ts";
import { readAgentRequest } from "./oauth.ts";
import { safeReturnPath } from "./return-path.ts";
import { parseSearch, stringifySearch } from "./search.ts";

test("instante aparece no horário de São Paulo", () => {
	expect(formatInstant("2026-03-10T01:30:00Z")).toBe("09/03/2026, 22:30");
});

test("dinheiro vai e volta em centavos, sem arredondar", () => {
	expect(formatMoney(123456)).toBe("R$\u00a01.234,56");
	expect(parseMoney("1.234,56")).toBe(123456);
	expect(parseMoney("R$ 0,07")).toBe(7);
	expect(parseMoney("1234,5")).toBe(123450);
	expect(parseMoney("-10")).toBe(-1000);
	for (const wrong of ["", "1.23", "1,234", "12.34,00", "abc", "1.234.56"]) {
		expect(parseMoney(wrong), wrong).toBeNull();
	}
});

test("número do CNJ e documentos ganham pontuação; o que não reconhece fica como veio", () => {
	expect(formatCnj("00012345620268130024")).toBe("0001234-56.2026.8.13.0024");
	expect(formatCnj("123")).toBe("123");
	expect(formatDocument("00000000191")).toBe("000.000.001-91");
	expect(formatDocument("00000000000191")).toBe("00.000.000/0001-91");
	expect(formatDocument("12ABC34501DE35")).toBe("12.ABC.345/01DE-35");
	expect(formatDocument("***.***.001-91")).toBe("***.***.001-91");
});

test("depois do login só se volta para dentro do Rito", () => {
	expect(safeReturnPath("/casos?page=2#x")).toBe("/casos?page=2#x");
	for (const wrong of [
		undefined,
		["/casos"],
		"casos",
		"https://mau.example",
		"//mau.example",
		"/\\mau.example",
		"/\t/mau.example",
		"javascript:alert(1)",
		"/api/auth/sign-out",
	]) {
		expect(safeReturnPath(wrong), String(wrong)).toBe("/hoje");
	}
});

test("a consulta assinada do login de agente sobrevive ao roteador", () => {
	const original =
		"client_id=https%3A%2F%2Fchatgpt.com%2Fc.json&scope=openid+rito%3Aread&redirect_uri=https%3A%2F%2Fchatgpt.com%2Fcb&state=&exp=1790000000&ba_param=ba_param&ba_param=client_id&ba_param=exp&ba_param=redirect_uri&ba_param=scope&ba_param=state&sig=a%2Bb%3D";
	const again = stringifySearch(parseSearch(`?${original}`));
	expect(again).toBe(`?${original}`);
	expect(readAgentRequest(`${again}&utm_source=x`)).toEqual({
		query: original,
		clientId: "https://chatgpt.com/c.json",
		redirectHost: "chatgpt.com",
		scopes: ["openid", "rito:read"],
	});
});

test("sem assinatura não é pedido de agente", () => {
	expect(readAgentRequest("?client_id=x&redirect_uri=https://x.example")).toBe(
		null,
	);
});
