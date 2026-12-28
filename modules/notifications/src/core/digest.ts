import type {
	AgendaApi,
	AppointmentSummary,
	CourtsApi,
	DeadlineSummary,
	DeadlinesApi,
	IdentityApi,
	NoticeSummary,
	SyncStatus,
	SystemApi,
} from "@rito/contracts";
import {
	addDays,
	type CivilDate,
	daysBetween,
	type Logger,
	type RequestContext,
	weekday,
} from "@rito/module-kit";
import { isUpcoming } from "./current-state.ts";
import type { EmailSection } from "./email.ts";
import { paths } from "./links.ts";
import {
	appointmentText,
	failedTasksText,
	isReading,
	noticeCountText,
	type OldNotices,
	syncProblemText,
	twoDatesText,
	waitingOldNoticesText,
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
	/** Há OAB cadastrada. Sem ela, o Rito não procura as publicações da advogada. */
	hasOab: boolean | null;
	failedTasks: number | null;
	/** Processos com andamento que esta pessoa ainda não leu. */
	movements: number;
	/** Publicações que já chegaram antigas e ninguém tratou. */
	oldNotices: OldNotices | null;
}

export interface Digest {
	subject: string;
	sections: EmailSection[];
	/** Nada a fazer e tudo consultado. No fim de semana, este resumo nem sai. */
	quiet: boolean;
}

export async function gatherDigest(
	deps: {
		identity: IdentityApi;
		deadlines: DeadlinesApi;
		agenda: AgendaApi;
		courts: CourtsApi;
		system: SystemApi;
	},
	ctx: RequestContext,
	input: { on: CivilDate; now: Date; logger: Logger },
): Promise<Omit<DigestData, "movements" | "oldNotices">> {
	const { on, now, logger } = input;
	const orNull = async <T>(work: Promise<T>): Promise<T | null> => {
		try {
			return await work;
		} catch (error) {
			logger.error({ err: error }, "digest source failed");
			return null;
		}
	};
	const [deadlines, appointments, notices, sync, oabs, failed] =
		await Promise.all([
			orNull(deps.deadlines.listPending(ctx, { until: addDays(on, 7) })),
			orNull(
				deps.agenda.listBetween(ctx, {
					from: now.toISOString(),
					to: endOfDay(addDays(on, 1)).toISOString(),
				}),
			),
			orNull(deps.courts.listUnhandledNotices(ctx, MAX_NOTICES + 1)),
			orNull(deps.courts.syncStatus(ctx)),
			orNull(deps.identity.listOabRegistrations(ctx)),
			orNull(deps.system.listFailedTasks(ctx)),
		]);
	return {
		on,
		deadlines,
		appointments: appointments?.filter(isUpcoming) ?? null,
		notices,
		sync,
		hasOab: oabs && oabs.length > 0,
		failedTasks: failed?.length ?? null,
	};
}

export function composeDigest(data: DigestData): Digest {
	const { on, deadlines, appointments, notices, sync, movements } = data;
	const byDate = (deadlines ?? []).toSorted((a, b) =>
		a.earliestOn.localeCompare(b.earliestOn),
	);
	const dated = byDate.filter((item) => !isReading(item));
	// O mais recente primeiro: numa lista cortada, é o que ainda dá para salvar.
	const past = dated.filter(({ earliestOn }) => earliestOn < on).reverse();
	const maybeOverdue = past.filter(({ dueOn }) => dueOn >= on);
	const overdue = past.filter(({ dueOn }) => dueOn < on);
	const dueToday = dated.filter(({ earliestOn }) => earliestOn === on);
	const next = dated.filter(({ earliestOn }) => earliestOn > on);
	const reading = byDate
		.filter(isReading)
		.toSorted(
			(a, b) =>
				Math.abs(daysBetween(on, a.earliestOn)) -
				Math.abs(daysBetween(on, b.earliestOn)),
		);
	const missingOab = data.hasOab === false;
	// Sem OAB, "nunca consultado" é só consequência.
	const watched = sync?.filter(
		(item) =>
			!(missingOab && item.source === "djen" && item.status === "never_ran"),
	);
	const problems = watched?.flatMap((item) => syncProblemText(item) ?? []) ?? [
		"Não consegui verificar se as consultas aos tribunais estão em dia. Confira no site do DJEN.",
	];
	if (sync?.length === 0) {
		problems.push("Nenhuma consulta automática aos tribunais está ativa.");
	}
	const failed = (what: string) => [
		{ text: `Não consegui carregar ${what} agora. Abra o Rito para conferir.` },
	];

	const internal =
		data.failedTasks === null
			? "Não consegui verificar se todas as tarefas internas do Rito foram concluídas."
			: data.failedTasks > 0
				? Object.values(failedTasksText(data.failedTasks)).join(". ")
				: null;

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

	if (internal) {
		add("Problema no Rito", [{ text: internal, path: paths.settings }]);
	}
	if (missingOab) {
		add("Cadastre sua OAB", [
			{
				text: "Nenhuma OAB cadastrada: o Rito não está procurando suas publicações.",
				path: paths.oabs,
			},
		]);
	}
	add(
		"Consultas aos tribunais com problema",
		problems.map((text) => ({ text, path: paths.courtSync })),
	);
	if (deadlines) {
		const line = (item: DeadlineSummary) => deadlineLine(item, on);
		add("Prazos vencidos", [
			...overdue.filter(({ status }) => status !== "proposed").map(line),
			...overdue.filter(({ status }) => status === "proposed").map(line),
		]);
		add("Prazos que podem ter vencido", maybeOverdue.map(line));
		add("Vencem hoje", dueToday.map(line));
		add("Vencem nos próximos 7 dias", next.map(line));
		if (dated.length === 0) {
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
						...(data.oldNotices
							? [
									{
										text: waitingOldNoticesText(data.oldNotices),
										path: paths.notices,
									},
								]
							: []),
					]
				: [
						{
							text:
								problems.length > 0 || missingOab
									? "Nenhuma publicação esperando leitura entre as que consegui consultar."
									: "Nenhuma publicação esperando leitura.",
						},
					],
		);
	} else {
		add("Publicações", failed("as publicações"));
	}
	add(
		"Publicações para ler",
		reading.map((item) => ({
			text: `Não achei prazo claro no texto. Data provisória: ${dateText(item.earliestOn)}.`,
			path: paths.deadline(item.id),
		})),
	);
	if (movements > 0) {
		add("Andamentos", [
			{
				text: `Andamento novo em ${plural(movements, "processo", "processos")}, ainda não lido.`,
				path: paths.home,
			},
		]);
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
		maybeOverdue.length > 0
			? plural(
					maybeOverdue.length,
					"prazo que pode ter vencido",
					"prazos que podem ter vencido",
				)
			: null,
		dueToday.length > 0 ? `${dueToday.length} para hoje` : null,
		missingOab ? "cadastre sua OAB" : null,
		problems.length === 0
			? null
			: watched?.length && watched.every(isOkOrNew)
				? "tribunal ainda não consultado"
				: "falha em consulta a tribunal",
		data.failedTasks ? "tarefas internas com falha" : null,
	].filter((part) => part !== null);
	return {
		subject: `Resumo de ${dateText(on)}${urgent.length > 0 ? `: ${urgent.join(", ")}` : ""}`,
		sections,
		quiet:
			problems.length === 0 &&
			!missingOab &&
			internal === null &&
			deadlines?.length === 0 &&
			notices?.length === 0 &&
			appointments?.length === 0,
	};
}

const isOkOrNew = ({ status }: SyncStatus) =>
	status === "ok" || status === "never_ran";

export const isWeekend = (date: CivilDate) => [0, 6].includes(weekday(date));

function deadlineLine(deadline: DeadlineSummary, on: CivilDate) {
	const notes = [
		deadline.status === "proposed" ? "ainda não conferido" : null,
		deadline.warnings.length > 0 ? "há um alerta sobre a data" : null,
	].filter((note) => note !== null);
	return {
		text: `${deadline.earliestOn === deadline.dueOn ? `Prazo de ${dateText(deadline.dueOn)}` : twoDatesText(deadline, on)}${notes.length > 0 ? `: ${notes.join(", ")}` : ""}.`,
		path: paths.deadline(deadline.id),
	};
}
