/** Nomes das rotinas na fila. */
export const syncJobs = {
	schedule: "schedule-sync",
	djen: "sync-djen-target",
	datajud: "sync-datajud-target",
	watchdog: "sync-watchdog",
} as const;

/** Reserva de um alvo. Igual ao tempo máximo do trabalho na fila. */
export const LEASE_SECONDS = 1_800;
