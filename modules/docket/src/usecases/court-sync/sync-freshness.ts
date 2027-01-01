import type { SyncStatus } from "@rito/contracts";

/** Aviso que vai junto de toda consulta do agente: sem ele, concluiria "não há nada novo". */
export function freshnessOf(sources: readonly SyncStatus[]) {
	const djen = sources.find(({ source }) => source === "djen");
	if (djen?.status === "ok") {
		return {
			reliable: true,
			lastFullCheckAt: djen.lastSuccessAt,
			warning: null,
		};
	}
	return {
		reliable: false,
		lastFullCheckAt: djen?.lastSuccessAt ?? null,
		warning:
			`A consulta ao DJEN não está em dia, então pode haver publicação que o Rito ainda não viu. Diga isso à pessoa e não afirme que não há novidade. ${djen?.detail ?? ""}`.trim(),
	};
}
