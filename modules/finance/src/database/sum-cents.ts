import { type SQL, sql } from "drizzle-orm";

/** Soma em centavos; sem linha nenhuma, zero. Com `where`, soma só as linhas que passam nele. */
export const sumCents = (value: SQL, where?: SQL) =>
	(where
		? sql`coalesce(sum(${value}) filter (where ${where}), 0)`
		: sql`coalesce(sum(${value}), 0)`
	).mapWith(centsFromSql);

/** `sum()` do PostgreSQL chega como texto. */
function centsFromSql(value: unknown): number {
	const cents = Number(value);
	if (!Number.isSafeInteger(cents)) throw new Error("cents out of range");
	return cents;
}
