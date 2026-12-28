/** R$ 1 bilhão. Folga enorme para o escritório e longe do limite de inteiro exato do JavaScript. */
export const MAX_CENTS = 100_000_000_000;

/** Divide sem perder centavo: a sobra vai, um centavo por vez, para as primeiras parcelas. */
export function splitCents(total: number, count: number): number[] {
	const base = Math.floor(total / count);
	const extra = total - base * count;
	return Array.from({ length: count }, (_, index) =>
		index < extra ? base + 1 : base,
	);
}

/** Percentual em pontos-base, com meio centavo arredondado para cima. Conta só com inteiros. */
export function percentOf(cents: number, basisPoints: number): number {
	return Number((BigInt(cents) * BigInt(basisPoints) + 5_000n) / 10_000n);
}

export function formatCents(cents: number): string {
	const whole = Math.floor(cents / 100).toLocaleString("pt-BR");
	return `R$ ${whole},${String(cents % 100).padStart(2, "0")}`;
}

/** 3000 vira `30%`; 1250 vira `12,5%`. */
export function formatBasisPoints(basisPoints: number): string {
	return `${(basisPoints / 100).toLocaleString("pt-BR", { maximumFractionDigits: 2 })}%`;
}

/** `sum()` do PostgreSQL chega como texto. */
export function centsFromSql(value: unknown): number {
	const cents = Number(value);
	if (!Number.isSafeInteger(cents)) throw new Error("cents out of range");
	return cents;
}
