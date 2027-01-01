import { expect, test } from "vitest";
import { contactUrl } from "./contact-form.ts";

const textOf = (url: string) => new URL(url).searchParams.get("text");

test("leva nome, área e mensagem para o WhatsApp", () => {
	const url = contactUrl("https://wa.me/5500000000000", {
		name: " Pessoa Exemplo ",
		area: "Família",
		message: "Dúvida sobre guarda & pensão #1\nPode ser à tarde?",
	});
	expect(url.startsWith("https://wa.me/5500000000000?text=")).toBe(true);
	expect(textOf(url)).toBe(
		"Olá, meu nome é Pessoa Exemplo. Assunto: Família.\n\nDúvida sobre guarda & pensão #1\nPode ser à tarde?",
	);
});

test("sem área, não fala de assunto", () => {
	const url = contactUrl("https://wa.me/5500000000000", {
		name: "Pessoa",
		area: "",
		message: "Oi",
	});
	expect(textOf(url)).toBe("Olá, meu nome é Pessoa.\n\nOi");
});
