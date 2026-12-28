import type {
	AgendaApi,
	AppointmentSummary,
	CourtsApi,
	DeadlineSummary,
	DeadlinesApi,
	NoticeSummary,
	SyncStatus,
} from "@rito/contracts";
import {
	addDays,
	type CivilDate,
	type Logger,
	type RequestContext,
	weekday,
} from "@rito/module-kit";
import { isUpcoming } from "./current-state.ts";
import type { EmailSection } from "./email.ts";
import { paths } from "./links.ts";
import {
	appointmentText,
	noticeCountText,
	syncProblemText,
} from "./messages.ts";
import { dateText, endOfDay, plural } from "./text.ts";

const MAX_NOTICES = 50;
const MAX_LINES = 20;

/** `null`: não deu para consultar. É diferente de lista vazia, e o e-mail diz isso. */
export interface DigestData {
	on: CivilDate;
	deadlines: DeadlineSummary[] | null;
	appointments: AppointmentSummary[] | null;
	notices: NoticeSummary[] | null;
	sync: SyncStatus[] | null;
}

export interface Digest {
	subject: string;
	sections: EmailSection[];
	/** Nada a fazer e tudo consultado. No fim de semana, este resumo nem sai. */
	quiet: boolean;
}

export async function gatherDigest(
	deps: { deadlines: DeadlinesApi; agenda: AgendaApi; courts: CourtsApi },
	ctx: RequestContext,
	input: { on: CivilDate; now: Date; logger: Logger },
): Promise<DigestData> {
	const { on, now, logger } = input;
	const orNull = async <T>(work: Promise<T>): Promise<T | null> => {
		try {
			return await work;
		} catch (error) {
			logger.error({ err: error }, "digest source failed");
			return null;
		}
	};
	const [deadlines, appointments, notices, sync] = await Promise.all([
		orNull(deps.deadlines.listPending(ctx, { until: addDays(on, 7) })),
		orNull(
			deps.agenda.listBetween(ctx, {
				from: now.toISOString(),
				to: endOfDay(addDays(on, 1)).toISOString(),
			}),
		),
		orNull(deps.courts.listUnhandledNotices(ctx, MAX_NOTICES + 1)),
		orNull(deps.courts.syncStatus(ctx)),
	]);
	return {
		on,
		deadlines,
		appointments: appointments?.filter(isUpcoming) ?? null,
		notices,
		sync,
	};
}

export function composeDigest(data: DigestData): Digest {
	const { on, deadlines, appointments, notices, sync } = data;
	const byDate = (deadlines ?? []).toSorted((a, b) =>
		a.dueOn.localeCompare(b.dueOn),
	);
	const overdue = byDate.filter(({ dueOn }) => dueOn < on);
	const dueToday = byDate.filter(({ dueOn }) => dueOn === on);
	const next = byDate.filter(({ dueOn }) => dueOn > on);
	const problems = sync?.flatMap((status) => syncProblemText(status) ?? []) ?? [
		"Não consegui verificar se as consultas aos tribunais estão em dia. Confira no site do DJEN.",
	];
	if (sync?.length === 0) {
		problems.push("Nenhuma consulta automática aos tribunais está ativa.");
	}
	const failed = (what: string) => [
		{ text: `Não consegui carregar ${what} agora. Abra o Rito para conferir.` },
	];

	const sections: EmailSection[] = [];
	const add = (title: string, lines: EmailSection["lines"]) => {
		if (lines.length === 0) return;
		const extra = lines.length - MAX_LINES;
		sections.push({
			title,
			lines:
				extra > 0
					? [
							...lines.slice(0, MAX_LINES),
							{
								text: `e mais ${extra}. Veja todos no Rito.`,
								path: paths.home,
							},
						]
					: lines,
		});
	};

	add(
		"Consultas aos tribunais com problema",
		problems.map((text) => ({ text, path: paths.courtSync })),
	);
	if (deadlines) {
		add("Prazos vencidos", overdue.map(deadlineLine));
		add("Vencem hoje", dueToday.map(deadlineLine));
		add("Vencem nos próximos 7 dias", next.map(deadlineLine));
		if (byDate.length === 0) {
			add("Prazos", [
				{ text: "Nenhum prazo vencido, para hoje ou para os próximos 7 dias." },
			]);
		}
	} else {
		add("Prazos", failed("os prazos"));
	}
	if (notices) {
		add(
			"Publicações",
			notices.length > 0
				? [
						{
							text: `${noticeCountText(notices.length, MAX_NOTICES)}.`,
							path: paths.notices,
						},
					]
				: [
						{
							text:
								problems.length > 0
									? "Nenhuma publicação esperando leitura entre as que consegui consultar."
									: "Nenhuma publicação esperando leitura.",
						},
					],
		);
	} else {
		add("Publicações", failed("as publicações"));
	}
	add(
		"Audiências e compromissos de hoje e amanhã",
		appointments?.map((item) => ({
			text: `${appointmentText(item)}.`,
			path: paths.appointment(item.id),
		})) ?? failed("a agenda"),
	);

	const urgent = [
		overdue.length > 0
			? plural(overdue.length, "prazo vencido", "prazos vencidos")
			: null,
		dueToday.length > 0 ? `${dueToday.length} para hoje` : null,
		problems.length > 0 ? "falha em consulta a tribunal" : null,
	].filter((part) => part !== null);
	return {
		subject: `Resumo de ${dateText(on)}${urgent.length > 0 ? `: ${urgent.join(", ")}` : ""}`,
		sections,
		quiet:
			problems.length === 0 &&
			deadlines?.length === 0 &&
			notices?.length === 0 &&
			appointments?.length === 0,
	};
}

export const isWeekend = (date: CivilDate) => [0, 6].includes(weekday(date));

function deadlineLine(deadline: DeadlineSummary) {
	const notes = [
		deadline.status === "proposed" ? "ainda não conferido" : null,
		deadline.warnings.length > 0 ? "há um alerta sobre a data" : null,
	].filter((note) => note !== null);
	return {
		text: `Prazo de ${dateText(deadline.dueOn)}${notes.length > 0 ? `: ${notes.join(", ")}` : ""}.`,
		path: paths.deadline(deadline.id),
	};
}
