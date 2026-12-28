import { type AnyColumn, and, type SQL, sql } from "drizzle-orm";

/** Todas as palavras, em qualquer ordem, sem ligar para acento nem maiúscula. */
export function matchesText(column: AnyColumn, query: string): SQL | undefined {
	const plain = sql`lower(regexp_replace(normalize(${column}, NFD), '[\\u0300-\\u036f]', '', 'g'))`;
	const words = query
		.normalize("NFD")
		.replace(/[\u0300-\u036f]/g, "")
		.toLowerCase()
		.split(/\s+/)
		.filter(Boolean)
		.slice(0, 10);
	return and(
		...words.map(
			(word) => sql`${plain} like ${`%${word.replace(/[\\%_]/g, "\\$&")}%`}`,
		),
	);
}
