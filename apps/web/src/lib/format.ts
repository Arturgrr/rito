export {
	formatCivilDate,
	formatCivilDateLong,
	todayInOffice,
} from "@rito/ui/lib/civil-date";

const OFFICE_TIME_ZONE = "America/Sao_Paulo";

const dateTime = new Intl.DateTimeFormat("pt-BR", {
	timeZone: OFFICE_TIME_ZONE,
	day: "2-digit",
	month: "2-digit",
	year: "numeric",
	hour: "2-digit",
	minute: "2-digit",
});
const time = new Intl.DateTimeFormat("pt-BR", {
	timeZone: OFFICE_TIME_ZONE,
	hour: "2-digit",
	minute: "2-digit",
});
const money = new Intl.NumberFormat("pt-BR", {
	style: "currency",
	currency: "BRL",
});

/**
 * Instante (ISO com fuso) no horário do escritório: `09/03/2026, 14:30`.
 * Para prazo ou data de publicação, que não têm hora, use `formatCivilDate`.
 */
export function formatInstant(iso: string): string {
	return dateTime.format(new Date(iso));
}

export function formatTime(iso: string): string {
	return time.format(new Date(iso));
}

export function formatMoney(cents: number): string {
	return money.format(cents / 100);
}

/** `1.234,56` vira `123456`. Devolve `null` se não for um valor em reais. */
export function parseMoney(text: string): number | null {
	const match = /^(-?)(?:R\$)?(\d{1,3}(?:\.\d{3})+|\d+)(?:,(\d{1,2}))?$/.exec(
		text.replace(/\s/g, ""),
	);
	if (!match) return null;
	const reais = Number((match[2] ?? "").replaceAll(".", ""));
	const cents = reais * 100 + Number((match[3] ?? "").padEnd(2, "0"));
	if (!Number.isSafeInteger(cents)) return null;
	return match[1] ? -cents : cents;
}

/** Aplica a máscara só se a quantidade de dígitos bate; senão mostra como veio. */
function mask(value: string, pattern: string): string {
	const digits = value.replace(/\D/g, "");
	if (digits.length !== pattern.replace(/[^0]/g, "").length) return value;
	let index = 0;
	return pattern.replace(/0/g, () => digits[index++] ?? "");
}

/** `NNNNNNN-DD.AAAA.J.TR.OOOO`, a numeração única do CNJ. */
export function formatCnj(value: string): string {
	return mask(value, "0000000-00.0000.0.00.0000");
}

/** CPF ou CNPJ. O CNPJ pode ter letras (formato novo, de 2026). Valor já mascarado fica como está. */
export function formatDocument(value: string): string {
	const plain = value.replace(/[.\-/\s]/g, "").toUpperCase();
	if (/^\d{11}$/.test(plain)) return mask(plain, "000.000.000-00");
	const cnpj = /^(.{2})(.{3})(.{3})(.{4})(\d{2})$/.exec(plain);
	if (!cnpj || !/^[0-9A-Z]{14}$/.test(plain)) return value;
	return `${cnpj[1]}.${cnpj[2]}.${cnpj[3]}/${cnpj[4]}-${cnpj[5]}`;
}
