import {
	countingRule,
	courtCode,
	type DeadlineComputation,
} from "@rito/contracts";
import {
	AppError,
	addDays,
	type CivilDate,
	plausibleDate,
	weekday,
} from "@rito/module-kit";
import { z } from "zod";
import { courtDays, courtYear } from "../closures/calendars/index.ts";
import {
	nationalHoliday,
	usualCourtClosure,
} from "../closures/calendars/national.ts";
import type { CalendarDay } from "../closures/calendars/types.ts";
import { describeDays, fold, formatDate } from "./text.ts";

/**
 * Conta de prazo, sem banco e sem relógio.
 *
 * Regra que não pode quebrar: na dúvida, o resultado é a data MAIS CEDO. Tirar um dia não útil da
 * conta só adianta o vencimento, então todo dia não confirmado em fonte oficial conta como útil e
 * vira aviso. O teste "sem calendário a data nunca fica depois" confere isso em milhares de casos.
 */

export const calculationInput = z.object({
	courtCode,
	availableOn: plausibleDate
		.optional()
		.describe("Disponibilização no DJEN. Informe esta ou `publishedOn`."),
	publishedOn: plausibleDate
		.optional()
		.describe("Publicação ou intimação. Informe esta ou `availableOn`."),
	days: z.number().int().min(1).max(3650),
	counting: countingRule,
	doubled: z.boolean().default(false),
	recess: z
		.enum(["suspends", "runs"])
		.optional()
		.describe(
			"Suspensão de 20/12 a 20/01. `runs` para réu preso, Lei Maria da Penha, medida urgente ou prazo que não é processual. Sem informar: dias úteis suspendem, dias corridos correm.",
		),
	locality: z
		.string()
		.trim()
		.min(2)
		.max(100)
		.optional()
		.describe("Cidade da comarca, para usar os feriados locais do escritório."),
});
export type CalculationInput = z.input<typeof calculationInput>;

/** Feriado ou suspensão cadastrada por uma pessoa do escritório. */
export interface OfficeClosure {
	startsOn: CivilDate;
	endsOn: CivilDate;
	kind: "closed" | "suspended";
	reason: string;
	/** Nulo vale para o tribunal todo. */
	locality: string | null;
}

type RecessMode = "suspends" | "runs";

/** A outra data possível, quando a regra que vale depende do caso. */
export interface Alternative {
	dueOn: CivilDate;
	counting: z.output<typeof countingRule>;
	recess: RecessMode;
}
export interface Computation extends DeadlineComputation {
	alternative: Alternative | null;
}
type Skipped = DeadlineComputation["skipped"];

export function publicationDate(
	court: string,
	availableOn: CivilDate,
	closures: readonly OfficeClosure[] = [],
): { publishedOn: CivilDate; warnings: string[]; skipped: Skipped } {
	const calendar = createCalendar(court, "suspends", closures);
	const found = findPublication(calendar, availableOn);
	return {
		...found,
		warnings: calendarWarnings(
			calendar,
			availableOn,
			found.publishedOn,
			found.skipped,
		),
	};
}

export function calculate(
	input: CalculationInput,
	closures: readonly OfficeClosure[] = [],
): Computation {
	const { availableOn, days, counting, doubled = false } = input;
	const informed = input.publishedOn;
	const from = availableOn ?? informed;
	if (!from || (availableOn && informed)) {
		throw new AppError(
			"invalid_input",
			"Informe a data de disponibilização ou a de publicação, só uma delas.",
		);
	}
	const mode: RecessMode =
		input.recess ?? (counting === "business_days" ? "suspends" : "runs");
	const countIn = (recess: RecessMode, total: number) => {
		const calendar = createCalendar(
			input.courtCode,
			recess,
			closures,
			input.locality,
		);
		const publication = informed
			? { publishedOn: informed, skipped: [] }
			: findPublication(calendar, from);
		const count =
			counting === "business_days" ? countBusinessDays : countCalendarDays;
		const counted = count(calendar, publication.publishedOn, total);
		return {
			calendar,
			publishedOn: publication.publishedOn,
			startsOn: counted.startsOn,
			dueOn: counted.dueOn,
			skipped: [...publication.skipped, ...counted.skipped],
		};
	};
	const total = doubled ? days * 2 : days;
	const counted = countIn(mode, total);
	const { calendar, publishedOn, skipped } = counted;

	const warnings: string[] = [];
	if (!availableOn) {
		const closed = calendar.closed(publishedOn);
		if (closed) {
			warnings.push(
				`A publicação informada (${formatDate(publishedOn)}) caiu em dia sem expediente: ${closed}. Confira essa data.`,
			);
		}
	}
	if (doubled) {
		warnings.push(
			`Prazo contado em dobro. Sem a dobra, vence em ${formatDate(countIn(mode, days).dueOn)}. A dobra não vale em Juizado Especial nem quando a lei já dá prazo próprio ao órgão (CPC, arts. 180, 183 e 186).`,
		);
	}
	let alternative: Alternative | null = null;
	if (some(publishedOn, counted.dueOn, inYearEndSuspension)) {
		const recess = mode === "runs" ? "suspends" : "runs";
		const other = countIn(recess, total);
		alternative = { dueOn: other.dueOn, counting, recess };
		const [running, suspended] =
			mode === "runs" ? [counted, other] : [other, counted];
		const missing = unconfirmedDays(calendar, from, suspended.dueOn).years;
		warnings.push(
			`Este prazo passa pelo recesso (20/12 a 20/01). Sem parar no recesso, vence em ${formatDate(running.dueOn)}; é o caso de réu preso, Lei Maria da Penha, medida urgente ou prazo que não é processual. Parando no recesso, vence em ${formatDate(suspended.dueOn)}. Usei ${formatDate(counted.dueOn)}. Confira qual vale.${
				missing.length > 0
					? ` Falta o calendário oficial de ${missing.join(" e ")} para confirmar essas datas.`
					: ""
			}`,
		);
	}
	warnings.push(
		...vacationWarnings(input.courtCode, publishedOn, counted.dueOn),
		...calendarWarnings(calendar, from, counted.dueOn, skipped),
	);
	return {
		publishedOn,
		startsOn: counted.startsOn,
		dueOn: counted.dueOn,
		skipped,
		warnings,
		officialCalendar:
			missingYears(calendar.court, from, counted.dueOn).length === 0,
		alternative,
	};
}

/**
 * Último dia para um ato que precisa vir `days` dias antes de um evento. Contando para trás, o dia não
 * útil é que adianta a data: aqui todo dia duvidoso conta como fechado.
 */
export function dateBefore(
	input: {
		courtCode: string;
		eventOn: CivilDate;
		days: number;
		counting: z.output<typeof countingRule>;
	},
	closures: readonly OfficeClosure[] = [],
): CivilDate {
	const { courtCode: court, eventOn, days, counting } = input;
	const calendar = createCalendar(court, "suspends", closures);
	const isOpen = (date: CivilDate) =>
		!calendar.closed(date) &&
		!calendar.suspended(date) &&
		courtDays(court, date).length === 0 &&
		!usualCourtClosure(date) &&
		!closures.some(
			({ startsOn, endsOn }) => startsOn <= date && date <= endsOn,
		);
	const previousOpen = (from: CivilDate) => {
		let date = from;
		while (!isOpen(date)) date = addDays(date, -1);
		return date;
	};
	if (counting === "calendar_days")
		return previousOpen(addDays(eventOn, -days));
	let date = eventOn;
	for (let counted = 0; counted < days; counted++) {
		date = previousOpen(addDays(date, -1));
	}
	return date;
}

// --- Calendário efetivo -----------------------------------------------------------------------

interface Calendar {
	court: string;
	mode: RecessMode;
	/** Motivo para o fórum estar fechado, ou `null` se há expediente. */
	closed(date: CivilDate): string | null;
	/** Motivo para o prazo estar suspenso, mesmo com expediente. */
	suspended(date: CivilDate): string | null;
	office: { used: OfficeClosure[]; ignored: OfficeClosure[] };
}

function createCalendar(
	court: string,
	mode: RecessMode,
	closures: readonly OfficeClosure[],
	locality?: string,
): Calendar {
	const applies = (closure: OfficeClosure) =>
		closure.locality === null ||
		(locality !== undefined && fold(closure.locality) === fold(locality));
	const used = closures.filter(applies);
	const ignored = closures.filter((closure) => !applies(closure));
	const officeReason = (date: CivilDate, kind: OfficeClosure["kind"]) => {
		const found = used.find(
			(closure) =>
				closure.kind === kind &&
				closure.startsOn <= date &&
				date <= closure.endsOn,
		);
		return found ? `${found.reason} (cadastrado pelo escritório)` : null;
	};
	const courtReason = (date: CivilDate, kind: CalendarDay["kind"]) => {
		const found = courtDays(court, date).find((day) => day.kind === kind);
		return found ? `${found.name} (calendário do ${court})` : null;
	};
	return {
		court,
		mode,
		closed(date) {
			const day = weekday(date);
			if (day === 0) return "domingo";
			if (day === 6) return "sábado";
			const national = nationalHoliday(date);
			return (
				(national && `${national} (feriado nacional)`) ??
				courtReason(date, "closed") ??
				officeReason(date, "closed") ??
				// Para prazo que não se suspende, o recesso conta como dia normal: dá a data mais cedo.
				(mode === "suspends" ? courtReason(date, "recess") : null)
			);
		},
		suspended(date) {
			if (mode === "runs") return null;
			if (inYearEndSuspension(date)) {
				return `prazos suspensos de 20/12 a 20/01 (${isLaborCourt(court) ? "CLT, art. 775-A" : "CPC, art. 220"})`;
			}
			return courtReason(date, "suspended") ?? officeReason(date, "suspended");
		},
		office: { used, ignored },
	};
}

function inYearEndSuspension(date: CivilDate): boolean {
	const monthDay = date.slice(5);
	return monthDay >= "12-20" || monthDay <= "01-20";
}

function isLaborCourt(court: string): boolean {
	return court.startsWith("TRT") || court === "TST";
}

// --- Contagem ---------------------------------------------------------------------------------

/** Publicação: primeiro dia com expediente depois da disponibilização (Lei 11.419/2006, art. 4º, § 3º). */
function findPublication(calendar: Calendar, availableOn: CivilDate) {
	const skipped: Skipped = [];
	let date = addDays(availableOn, 1);
	for (let why = calendar.closed(date); why; why = calendar.closed(date)) {
		skipped.push({ date, reason: why });
		date = addDays(date, 1);
	}
	return { publishedOn: date, skipped };
}

/** Avança até um dia em que o prazo pode começar ou terminar. */
function nextCountable(
	calendar: Calendar,
	from: CivilDate,
	skipped: Skipped,
): CivilDate {
	let date = from;
	for (;;) {
		const why = calendar.closed(date) ?? calendar.suspended(date);
		if (!why) return date;
		skipped.push({ date, reason: why });
		date = addDays(date, 1);
	}
}

/** CPC, arts. 219 e 224: exclui o dia da publicação, inclui o do vencimento. */
function countBusinessDays(
	calendar: Calendar,
	publishedOn: CivilDate,
	total: number,
) {
	const skipped: Skipped = [];
	const startsOn = nextCountable(calendar, addDays(publishedOn, 1), skipped);
	let dueOn = startsOn;
	for (let counted = 1; counted < total; counted++) {
		dueOn = nextCountable(calendar, addDays(dueOn, 1), skipped);
	}
	return { startsOn, dueOn, skipped };
}

/** Começa e termina em dia com expediente (CPC, art. 224; CPP, art. 798); no meio, conta tudo. */
function countCalendarDays(
	calendar: Calendar,
	publishedOn: CivilDate,
	total: number,
) {
	const skipped: Skipped = [];
	const startsOn = nextCountable(calendar, addDays(publishedOn, 1), skipped);
	let date = startsOn;
	for (let counted = 1; counted < total; ) {
		date = addDays(date, 1);
		const why = calendar.suspended(date);
		if (why) skipped.push({ date, reason: why });
		else counted++;
	}
	return { startsOn, dueOn: nextCountable(calendar, date, skipped), skipped };
}

// --- Avisos -----------------------------------------------------------------------------------

function vacationWarnings(
	court: string,
	publishedOn: CivilDate,
	dueOn: CivilDate,
): string[] {
	const ministersVacation = (date: CivilDate) => {
		const monthDay = date.slice(5);
		return (
			(monthDay >= "01-21" && monthDay <= "01-31") ||
			(monthDay >= "07-02" && monthDay <= "07-31")
		);
	};
	if (
		["STF", "STJ", "TST"].includes(court) &&
		some(publishedOn, dueOn, ministersVacation)
	) {
		return [
			`O ${court} pode suspender prazos nas férias dos ministros (janeiro e julho). Esta conta não considerou isso, então a data pode estar mais cedo.`,
		];
	}
	return [];
}

function calendarWarnings(
	calendar: Calendar,
	from: CivilDate,
	dueOn: CivilDate,
	skipped: Skipped,
): string[] {
	const { court, office } = calendar;
	const warnings: string[] = [];
	const skippedDates = new Set(skipped.map((day) => day.date));
	const optional: { date: CivilDate; name: string }[] = [];
	const suspendedByCourt: { date: CivilDate; name: string }[] = [];
	for (let date = addDays(from, 1); date <= dueOn; date = addDays(date, 1)) {
		const known = courtDays(court, date);
		if (skippedDates.has(date)) {
			const act = known.find((day) => day.kind === "suspended");
			if (act && !calendar.closed(date)) suspendedByCourt.push(act);
			continue;
		}
		if (weekday(date) === 0 || weekday(date) === 6) continue;
		const doubtful = known.find(
			(day) => day.kind === "optional" || day.kind === "local",
		);
		if (doubtful) optional.push(doubtful);
	}
	if (suspendedByCourt.length > 0) {
		warnings.push(
			`Não contei ${describeDays(suspendedByCourt)}. Confira se vale para este processo.`,
		);
	}

	const overlaps = (closure: OfficeClosure) =>
		closure.startsOn <= dueOn && closure.endsOn > from;
	const describe = (closure: OfficeClosure) =>
		`${closure.reason}, ${formatDate(closure.startsOn)}${closure.endsOn === closure.startsOn ? "" : ` a ${formatDate(closure.endsOn)}`}${closure.locality ? ` (${closure.locality})` : ""}`;
	const used = office.used.filter(overlaps);
	if (used.length > 0) {
		warnings.push(
			`Usei feriados ou suspensões cadastrados pelo escritório: ${used.map(describe).join("; ")}.`,
		);
	}
	// Daqui para baixo, a data pode estar cedo demais, nunca tarde.
	const { days: unconfirmed, years } = unconfirmedDays(calendar, from, dueOn);
	if (years.length > 0) {
		warnings.push(
			`Falta no Rito o calendário oficial do ${court} para ${years.join(" e ")}. Contei só os feriados confirmados, então o prazo pode vencer depois desta data, não antes. Confira no site do tribunal.`,
		);
	}
	if (unconfirmed.length > 0) {
		warnings.push(
			`Contei como dia útil, porque o calendário do ${court} não está confirmado: ${describeDays(unconfirmed)}.`,
		);
	}
	if (optional.length > 0) {
		warnings.push(
			`Contei como dia útil, mas o fórum pode ter fechado (ponto facultativo ou feriado só em algumas cidades): ${describeDays(optional)}.`,
		);
	}
	const ignored = office.ignored.filter(overlaps);
	if (ignored.length > 0) {
		warnings.push(
			`Não usei feriados locais cadastrados para outra cidade ou sem cidade informada na conta: ${ignored.map(describe).join("; ")}.`,
		);
	}
	return warnings;
}

/**
 * Dias contados como úteis que o tribunal pode fechar, e os anos em que falta confirmar. Calendário
 * parcial só entra se algum desses dias estiver na conta; sem isso, a falta não muda a data.
 */
function unconfirmedDays(
	{ court, closed }: Calendar,
	from: CivilDate,
	to: CivilDate,
): { days: { date: CivilDate; name: string }[]; years: number[] } {
	const days: { date: CivilDate; name: string }[] = [];
	const years = new Set<number>();
	for (const year of missingYears(court, from, to)) {
		if (!courtYear(court, year)) years.add(year);
	}
	for (let date = addDays(from, 1); date <= to; date = addDays(date, 1)) {
		const year = Number(date.slice(0, 4));
		const day = weekday(date);
		if (day === 0 || day === 6 || closed(date)) continue;
		if (courtYear(court, year)?.coverage === "official") continue;
		// Já sai no aviso de ponto facultativo e feriado local.
		if (courtDays(court, date).length > 0) continue;
		const isBridge =
			(day === 1 && closed(addDays(date, 1))) ||
			(day === 5 && closed(addDays(date, -1)));
		const name =
			usualCourtClosure(date) ?? (isBridge ? "ponte de feriado" : null);
		if (!name) continue;
		days.push({ date, name });
		years.add(year);
	}
	return { days, years: [...years].sort() };
}

function missingYears(court: string, from: CivilDate, to: CivilDate): number[] {
	const years: number[] = [];
	const last = Number(to.slice(0, 4));
	for (let year = Number(from.slice(0, 4)); year <= last; year++) {
		if (courtYear(court, year)?.coverage !== "official") years.push(year);
	}
	return years;
}

function some(
	after: CivilDate,
	until: CivilDate,
	matches: (date: CivilDate) => boolean,
): boolean {
	for (let date = addDays(after, 1); date <= until; date = addDays(date, 1)) {
		if (matches(date)) return true;
	}
	return false;
}
