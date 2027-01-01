import pg from "pg";

export function createPool(
	connectionString: string,
	options: { max?: number; role?: string } = {},
): pg.Pool {
	const pool = new pg.Pool({
		connectionString,
		max: options.max ?? 10,
		connectionTimeoutMillis: 10_000,
		idleTimeoutMillis: 30_000,
		options: [
			"-c statement_timeout=30000",
			"-c idle_in_transaction_session_timeout=60000",
			"-c timezone=UTC",
			...(options.role ? [`-c role=${options.role}`] : []),
		].join(" "),
	});
	// Sem este ouvinte, a queda de uma conexão ociosa derruba o processo inteiro.
	pool.on("error", () => {});
	return pool;
}
