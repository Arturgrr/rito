import { AppError, type CivilDate } from "@rito/module-kit";
import { type Period, periodBetween } from "./office-time.ts";

export type When =
	| { allDay: false; startsAt: string; endsAt: string }
	/** Dias civis de São Paulo, os dois incluídos. */
	| { allDay: true; startsOn: CivilDate; endsOn: CivilDate };

const MAX_DAYS = 366;
/** Mais apertado que `plausibleDate`, que aceita 2062: compromisso não se marca com 10 anos de distância. */
const MAX_DISTANCE_DAYS = 10 * 366;

export function resolveWhen(when: When): Period {
	const period = when.allDay
		? periodBetween({ from: when.startsOn, to: when.endsOn })
		: periodBetween({ from: when.startsAt, to: when.endsAt });
	const distance = Math.abs(period.startsAt.getTime() - Date.now());
	if (distance > MAX_DISTANCE_DAYS * 86_400_000) {
		throw new AppError("invalid_input", "Confira o ano do compromisso.");
	}
	const days =
		(period.endsAt.getTime() - period.startsAt.getTime()) / 86_400_000;
	if (days > MAX_DAYS) {
		throw new AppError(
			"invalid_input",
			"O compromisso passa de um ano. Confira as datas.",
		);
	}
	return period;
}
