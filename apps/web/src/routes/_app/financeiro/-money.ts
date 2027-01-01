import { addMonths } from "@rito/ui/lib/civil-date";
import { z } from "zod";
import { formatMoney, parseMoney } from "@/lib/format.ts";

/** O mesmo teto da API: R$ 1 bilhão. */
const MAX_CENTS = 100_000_000_000;

/** `1.234,56` vira `123456`. `null` se não for um valor maior que zero que a API aceite. */
export function toCents(text: string): number | null {
	const cents = parseMoney(text);
	return cents !== null && cents > 0 && cents <= MAX_CENTS ? cents : null;
}

export const moneyText = z
	.string()
	.refine((text) => toCents(text) !== null, "Escreva o valor assim: 1.234,56.");

/** Quem submeteu já passou por `moneyText`; se não passou, melhor falhar do que gravar outro valor. */
export function centsOf(text: string): number {
	const cents = toCents(text);
	if (cents === null) throw new Error("money text was not validated");
	return cents;
}

/** Como o valor foi entendido, para a pessoa ver a diferença entre 1.234 e 1,234 antes de salvar. */
export function moneyHint(text: string): string | undefined {
	const cents = toCents(text);
	return cents === null ? undefined : formatMoney(cents);
}

/** Valor para preencher um campo: `1.234,56`, sem o símbolo. */
export function moneyInputValue(cents: number): string {
	return (cents / 100).toLocaleString("pt-BR", { minimumFractionDigits: 2 });
}

/** `12,5%` vira 1250 pontos-base. `null` fora de 0,01% a 100%. */
export function parsePercent(text: string): number | null {
	const match = /^(\d{1,3})(?:,(\d{1,2}))?%?$/.exec(text.replace(/\s/g, ""));
	if (!match) return null;
	const basisPoints =
		Number(match[1]) * 100 + Number((match[2] ?? "").padEnd(2, "0"));
	return basisPoints >= 1 && basisPoints <= 10_000 ? basisPoints : null;
}

export function formatPercent(basisPoints: number): string {
	return `${(basisPoints / 100).toLocaleString("pt-BR", { maximumFractionDigits: 2 })}%`;
}

/** A mesma conta da API: só inteiros, com meio centavo arredondado para cima. */
export function percentOf(cents: number, basisPoints: number): number {
	return Number((BigInt(cents) * BigInt(basisPoints) + 5_000n) / 10_000n);
}

export interface PlannedInstallment {
	number: number;
	amountCents: number;
	dueOn: string;
}

/** As parcelas que a API vai criar: a sobra da divisão vai, um centavo por vez, para as primeiras. */
export function planInstallments(
	totalCents: number,
	count: number,
	firstDueOn: string,
): PlannedInstallment[] {
	const base = Math.floor(totalCents / count);
	const extra = totalCents - base * count;
	return Array.from({ length: count }, (_, index) => ({
		number: index + 1,
		amountCents: index < extra ? base + 1 : base,
		// Sempre da data original: contar de fevereiro faria o dia 31 virar 28 para sempre.
		dueOn: addMonths(firstDueOn, index),
	}));
}
