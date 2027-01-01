import type { ClaimFilter } from "../../repositories/sync-cursor-repository.ts";

/** Quem clica várias vezes em "sincronizar agora" não consulta o tribunal várias vezes. */
const FORCE_SPACING_MS = 2 * 60_000;

/** `force`: a pessoa pediu agora, então não espera o horário marcado. */
export const claimFilter = (now: Date, force: boolean): ClaimFilter => ({
	now,
	attemptedUntil: force ? new Date(now.getTime() - FORCE_SPACING_MS) : null,
});
