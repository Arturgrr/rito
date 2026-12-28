import { systemClock } from "./core/clock.ts";
import { defineCourtsModule } from "./module.ts";

export type { CourtsDeps } from "./module.ts";

/** Publicações do DJEN e andamentos do DataJud, consultados automaticamente. */
export const courtsModule = defineCourtsModule({
	fetch: globalThis.fetch,
	clock: systemClock,
});
