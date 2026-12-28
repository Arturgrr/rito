import { courtCode } from "@rito/contracts";
import { expect, test } from "vitest";
import { courtFromCnj, datajudIndex, toCourtCode } from "./court-codes.ts";
import { readDatajudDate } from "./datajud-client.ts";
import { oabQueries } from "./oab.ts";
import { toPlainText } from "./plain-text.ts";
import { retryAfterMs } from "./request-spacer.ts";

test("texto do tribunal vira texto puro sem perder conteúdo", () => {
	expect(
		toPlainText(
			"<head><style>x</style></head><table><tr><td>AUTOR</td><td>: Jos&eacute;</td></tr></table>valor < 10 e > 5<br>&#186; &ordm; &desconhecida; a\u0000b",
		),
	).toBe("AUTOR : José\n\nvalor < 10 e > 5\nº º &desconhecida; ab");
	expect(toPlainText("a\n\n\n\n  b")).toBe("a\n\nb");
	expect(toPlainText("&Agrave; &atilde; &yuml; &iexcl;")).toBe("À ã ÿ ¡");
});

test("tribunal reconhecido pela sigla ou pelo número do processo", () => {
	expect(toCourtCode("tjmg", null)).toBe("TJMG");
	expect(toCourtCode("TRE-MG", null)).toBe("TREMG");
	expect(toCourtCode("PJeCor/CNJ", "00000010020265030001")).toBe("TRT3");
	expect(toCourtCode("??", null)).toBeNull();
	expect(courtFromCnj("00000010020264060001")).toBe("TRF6");
	expect(courtFromCnj("00000010020268130001")).toBe("TJMG");
	expect(datajudIndex("TRT3")).toBe("trt3");
	expect(datajudIndex("TREMG")).toBe("tre-mg");
	expect(datajudIndex("STF")).toBeNull();
});

test("siglas ficam no mesmo formato do módulo de casos", () => {
	const cases = [
		["TRE-MG", "TREMG"],
		["TRE-DF", "TREDF"],
		["TRE-DFT", "TREDF"],
		["TJDFT", "TJDFT"],
		["TJDF", "TJDFT"],
		["TRT-03", "TRT3"],
		["TRT10", "TRT10"],
		["trf 6", "TRF6"],
	] as const;
	for (const [sent, expected] of cases) {
		expect(toCourtCode(sent, null)).toBe(expected);
		expect(courtCode.safeParse(expected).success).toBe(true);
	}
	const ofCnj = (segmentAndCourt: string) =>
		courtFromCnj(`0000001002026${segmentAndCourt}0001`);
	expect(ofCnj("607")).toBe("TREDF");
	expect(ofCnj("807")).toBe("TJDFT");
	expect(ofCnj("913")).toBe("TJMMG");
	expect(ofCnj("590")).toBe("CSJT");
	// Nome de sistema não é tribunal: vale o número do processo.
	expect(toCourtCode("SEEU", "00000010020268130001")).toBe("TJMG");
	expect(datajudIndex("TREDF")).toBe("tre-dft");
	expect(datajudIndex("TJDFT")).toBe("tjdft");
});

test("variações de OAB", () => {
	expect(oabQueries("123456").map(({ number }) => number)).toEqual(["123456"]);
	expect(oabQueries("1234").map(({ number }) => number)).toEqual([
		"1234",
		"001234",
	]);
	expect(oabQueries("1234B").map(({ number }) => number)).toEqual([
		"1234-B",
		"1234B",
		"1234",
	]);
});

test("datas do DataJud em qualquer formato", () => {
	const iso = (value: string) => readDatajudDate(value)?.toISOString() ?? null;
	expect(iso("20181029000000")).toBe("2018-10-29T03:00:00.000Z");
	expect(iso("20181029")).toBe("2018-10-29T03:00:00.000Z");
	expect(iso("2018-10-29T00:00:00.000Z")).toBe("2018-10-29T03:00:00.000Z");
	expect(iso("2026-06-08T14:55:23")).toBe("2026-06-08T17:55:23.000Z");
	expect(iso("2026-06-08T14:55:23-03:00")).toBe("2026-06-08T17:55:23.000Z");
	expect(iso("2026-06-08")).toBe("2026-06-08T03:00:00.000Z");
	expect(iso("ontem")).toBeNull();
	expect(iso("")).toBeNull();
});

test("Retry-After em segundos ou data", () => {
	const now = new Date("2026-06-15T15:00:00Z");
	expect(retryAfterMs("30", now)).toBe(30_000);
	expect(retryAfterMs("Mon, 15 Jun 2026 15:01:00 GMT", now)).toBe(60_000);
	expect(retryAfterMs(null, now)).toBeNull();
	expect(retryAfterMs("logo", now)).toBeNull();
});
