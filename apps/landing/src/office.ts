import { z } from "zod";

const digits = (text: string) => text.replace(/\D/g, "");

/** Dados do escritório na página. O que faltar sai como exemplo, para ninguém publicar dado real no repositório. */
export const officeEnv = z.object({
	OFFICE_NAME: z.string().default("Seu Escritório"),
	OFFICE_LAWYER: z.string().default("Nome Sobrenome"),
	OFFICE_OAB: z.string().default("OAB/UF 000.000"),
	OFFICE_CITY: z.string().default("Sua Cidade - UF"),
	OFFICE_ADDRESS: z.string().default("Rua Exemplo, 100, Centro"),
	OFFICE_HOURS: z.string().default("Segunda a sexta, das 9h às 18h"),
	OFFICE_SINCE: z
		.string()
		.regex(/^\d{4}$/, "use o ano, como 2010")
		.default("2010"),
	OFFICE_SERVICE: z.string().default("presencial e online"),
	OFFICE_EDUCATION: z.string().default("Direito, Universidade Exemplo"),
	OFFICE_SPECIALTY: z.string().default("Direito Civil e de Família"),
	OFFICE_EMAIL: z.email().default("contato@seuescritorio.adv.br"),
	OFFICE_PHONE: z
		.string()
		.refine(
			(phone) => /^\d{10,11}$/.test(digits(phone)),
			"use o DDD e o número",
		)
		.default("(00) 00000-0000"),
	OFFICE_WHATSAPP: z
		.string()
		.refine(
			(phone) => /^55\d{10,11}$/.test(digits(phone)),
			"use 55, o DDD e o número",
		)
		.default("5500000000000"),
});

/** Troca cada `{{campo}}` do HTML pelo dado do escritório. Campo desconhecido derruba o build. */
export function fillOffice(
	html: string,
	env: z.output<typeof officeEnv>,
): string {
	const fields = new Map([
		["name", env.OFFICE_NAME],
		["lawyer", env.OFFICE_LAWYER],
		["oab", env.OFFICE_OAB],
		["city", env.OFFICE_CITY],
		["address", env.OFFICE_ADDRESS],
		["hours", env.OFFICE_HOURS],
		["since", env.OFFICE_SINCE],
		["service", env.OFFICE_SERVICE],
		["education", env.OFFICE_EDUCATION],
		["specialty", env.OFFICE_SPECIALTY],
		["email", env.OFFICE_EMAIL],
		["phone", env.OFFICE_PHONE],
		["phoneUrl", `tel:+55${digits(env.OFFICE_PHONE)}`],
		["whatsappUrl", `https://wa.me/${digits(env.OFFICE_WHATSAPP)}`],
		[
			"mapUrl",
			`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${env.OFFICE_ADDRESS}, ${env.OFFICE_CITY}`)}`,
		],
	]);
	return html.replace(/\{\{(\w+)\}\}/g, (_, field: string) => {
		const value = fields.get(field);
		if (value === undefined) {
			throw new Error(`Campo desconhecido na página: ${field}`);
		}
		return escapeHtml(value);
	});
}

function escapeHtml(text: string): string {
	return text
		.replaceAll("&", "&amp;")
		.replaceAll("<", "&lt;")
		.replaceAll(">", "&gt;")
		.replaceAll('"', "&quot;");
}
