import type { ComboboxOption } from "@rito/ui/components/combobox";
import { addDays, isCivilDate } from "@rito/ui/lib/civil-date";
import { z } from "zod";
import { formatTime, todayInOffice } from "@/lib/format.ts";
import { normalizeTime } from "@/lib/masks.ts";
import type { AppointmentDetail, CreateBody } from "./-queries.ts";
import { isTime, officeInstant } from "./-time.ts";

/** Criar pede tudo. Depois, dados e horário mudam em separado: remarcar fica no histórico. */
export type FormMode = "create" | "edit" | "reschedule";

const text = (max: number) =>
	z.string().trim().max(max, "Este texto passou do tamanho máximo.");

/** A API recusa ano trocado: mais de dez anos de distância de hoje, para trás ou para a frente. */
const MAX_DISTANCE_DAYS = 3650;
/** O primeiro dia conta: 365 dias depois do começo completam 366. */
const MAX_LAST_DAY = 365;

function plausibleDay(date: string): boolean {
	const today = todayInOffice();
	return (
		isCivilDate(date) &&
		date >= addDays(today, -MAX_DISTANCE_DAYS) &&
		date <= addDays(today, MAX_DISTANCE_DAYS)
	);
}

const values = z.object({
	kind: z.enum(["hearing", "meeting", "expert_examination", "other"]),
	title: z.string().trim(),
	location: text(300),
	videoUrl: z.string().trim(),
	linkedCase: z
		.object({
			value: z.string(),
			label: z.string(),
			description: z.string().optional(),
		})
		.nullable(),
	notes: text(5000),
	allDay: z.boolean(),
	date: z.string(),
	start: z.string(),
	end: z.string(),
	/** Só para o que dura mais de um dia. Vazio é o mesmo dia do começo. */
	lastDate: z.string(),
	reason: text(500),
});
export type AppointmentValues = z.input<typeof values>;
type WhenValues = Pick<
	AppointmentValues,
	"allDay" | "date" | "start" | "end" | "lastDate"
>;

export function appointmentSchema(mode: FormMode) {
	return values.superRefine((value, issues) => {
		const fail = (path: keyof AppointmentValues, message: string) =>
			issues.addIssue({ code: "custom", path: [path], message });
		if (mode !== "reschedule") {
			if (value.title.length < 2) fail("title", "Dê um título ao compromisso.");
			if (value.title.length > 200) fail("title", "Use no máximo 200 letras.");
			if (value.videoUrl && !videoLink(value.videoUrl)) {
				fail("videoUrl", "Cole o link inteiro, começando com https://");
			}
		}
		if (mode === "edit") return;
		if (!isCivilDate(value.date)) {
			fail("date", "Escolha o dia.");
			return;
		}
		if (!plausibleDay(value.date)) {
			fail("date", "Confira o ano: fica a mais de 10 anos de hoje.");
		}
		const last = value.lastDate || value.date;
		if (!isCivilDate(last)) fail("lastDate", "Confira o último dia.");
		else if (last < value.date) {
			fail("lastDate", "O último dia não pode ser antes do primeiro.");
		} else if (last > addDays(value.date, MAX_LAST_DAY)) {
			fail("lastDate", "O compromisso passa de um ano. Confira o último dia.");
		}
		if (value.allDay) return;
		if (!isTime(value.start)) fail("start", "Digite a hora, como 14:30.");
		if (!isTime(value.end)) fail("end", "Digite a hora, como 15:30.");
		if (
			isTime(value.start) &&
			isTime(value.end) &&
			last === value.date &&
			normalizeTime(value.end) <= normalizeTime(value.start)
		) {
			fail("end", "O fim precisa ser depois do começo.");
		}
	});
}

/** Aceita `meet.google.com/abc` colado sem o começo. Só vale `https`. */
export function videoLink(text: string): string | null {
	const typed = text.trim();
	const candidate = /^[a-z][a-z\d+.-]*:/i.test(typed)
		? typed
		: `https://${typed}`;
	if (!URL.canParse(candidate)) return null;
	const url = new URL(candidate);
	return url.protocol === "https:" && url.hostname.includes(".")
		? url.href
		: null;
}

/** `null` enquanto dia ou hora não estiverem completos. */
export function whenBody(value: WhenValues): CreateBody["when"] | null {
	const last = value.lastDate || value.date;
	if (!plausibleDay(value.date) || !isCivilDate(last)) return null;
	if (value.allDay) {
		return last < value.date
			? null
			: { allDay: true, startsOn: value.date, endsOn: last };
	}
	if (!isTime(value.start) || !isTime(value.end)) return null;
	const startsAt = officeInstant(value.date, normalizeTime(value.start));
	const endsAt = officeInstant(last, normalizeTime(value.end));
	return endsAt > startsAt ? { allDay: false, startsAt, endsAt } : null;
}

export function detailsBody(
	value: AppointmentValues,
): Omit<CreateBody, "when"> {
	return {
		title: value.title.trim(),
		kind: value.kind,
		location: value.location.trim() || null,
		videoUrl: value.videoUrl.trim() ? videoLink(value.videoUrl) : null,
		caseId: value.linkedCase?.value ?? null,
		notes: value.notes.trim() || null,
	};
}

export function newValues(input: {
	date: string;
	linkedCase?: ComboboxOption;
}): AppointmentValues {
	return {
		kind: "hearing",
		title: "",
		location: "",
		videoUrl: "",
		linkedCase: input.linkedCase ?? null,
		notes: "",
		allDay: false,
		date: input.date,
		start: "",
		end: "",
		lastDate: "",
		reason: "",
	};
}

export function valuesOf(item: AppointmentDetail): AppointmentValues {
	return {
		kind: item.kind,
		title: item.title,
		location: item.location ?? "",
		videoUrl: item.videoUrl ?? "",
		linkedCase: item.caseId
			? { value: item.caseId, label: item.caseTitle ?? "Caso ligado" }
			: null,
		notes: item.notes ?? "",
		allDay: item.allDay,
		date: item.startsOn,
		start: item.allDay ? "" : formatTime(item.startsAt),
		end: item.allDay ? "" : formatTime(item.endsAt),
		lastDate: item.endsOn === item.startsOn ? "" : item.endsOn,
		reason: "",
	};
}

/** Minutos desde a meia-noite, ou `null` se ainda não é uma hora. */
function minutesOf(time: string): number | null {
	if (!isTime(time)) return null;
	const [hour = 0, minute = 0] = normalizeTime(time).split(":").map(Number);
	return hour * 60 + minute;
}

/**
 * O fim acompanha o começo e a duração fica igual. Sem fim ainda, sugere uma hora, o mais comum. Vazio se
 * cairia no dia seguinte: aí a pessoa escolhe.
 */
export function endFollowing(
	previousStart: string,
	start: string,
	end: string,
): string {
	const from = minutesOf(previousStart);
	const to = minutesOf(start);
	const until = minutesOf(end);
	if (to === null) return end;
	if (end.trim() !== "" && (from === null || until === null || until <= from)) {
		return end;
	}
	const length = from !== null && until !== null ? until - from : 60;
	const next = to + length;
	if (next >= 24 * 60) return "";
	return `${String(Math.floor(next / 60)).padStart(2, "0")}:${String(next % 60).padStart(2, "0")}`;
}

/** Em compromisso de vários dias, mudar o primeiro leva o último junto. */
export function lastDateFollowing(
	previousDate: string,
	date: string,
	lastDate: string,
): string {
	if (![previousDate, date, lastDate].every(isCivilDate)) return lastDate;
	if (lastDate < previousDate) return lastDate;
	const days = (Date.parse(date) - Date.parse(previousDate)) / 86_400_000;
	return addDays(lastDate, days);
}
