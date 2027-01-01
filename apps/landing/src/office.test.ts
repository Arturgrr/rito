import { InvalidEnvError, parseEnv } from "@rito/env";
import { expect, test } from "vitest";
import { fillOffice, officeEnv } from "./office.ts";

const fill = (html: string, env: Record<string, string> = {}) =>
	fillOffice(html, parseEnv(officeEnv, env));

test("preenche a página, e o que faltar sai como exemplo", () => {
	expect(
		fill("<title>{{name}} em {{city}}</title>", { OFFICE_NAME: "Exemplo" }),
	).toBe("<title>Exemplo em Sua Cidade - UF</title>");
});

test("monta os links a partir do telefone, do WhatsApp e do endereço", () => {
	const env = {
		OFFICE_PHONE: "(31) 0000-0000",
		OFFICE_WHATSAPP: "+55 (31) 00000-0000",
		OFFICE_ADDRESS: "Rua A, 1",
		OFFICE_CITY: "Cidade - MG",
	};
	expect(fill("{{phoneUrl}} {{whatsappUrl}}", env)).toBe(
		"tel:+553100000000 https://wa.me/5531000000000",
	);
	expect(fill("{{mapUrl}}", env)).toContain(
		"query=Rua%20A%2C%201%2C%20Cidade%20-%20MG",
	);
});

test("dado com sinal de HTML não vira HTML", () => {
	expect(fill('<a title="{{name}}">', { OFFICE_NAME: '"A" & <B>' })).toBe(
		'<a title="&quot;A&quot; &amp; &lt;B&gt;">',
	);
});

test("campo desconhecido e número errado param o build", () => {
	expect(() => fill("{{nome}}")).toThrow("nome");
	expect(() => fill("", { OFFICE_WHATSAPP: "31 0000-0000" })).toThrow(
		InvalidEnvError,
	);
});
