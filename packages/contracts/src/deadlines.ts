import {
	type CivilDate,
	civilDate,
	defineEvent,
	type RequestContext,
} from "@rito/module-kit";
import { z } from "zod";

/** `proposed` precisa de uma pessoa para virar `open`. Só pessoa confirma, cumpre, altera ou dispensa. */
export const deadlineStatus = z.enum(["proposed", "open", "done", "dismissed"]);
export const countingRule = z.enum(["business_days", "calendar_days"]);

export interface DeadlineSummary {
	id: string;
	title: string;
	status: z.output<typeof deadlineStatus>;
	/** Último dia para cumprir. */
	dueOn: CivilDate;
	/**
	 * Enquanto ninguém confirma, a mais cedo entre as datas possíveis; depois, igual a `dueOn`. É por ela que se
	 * ordena, agrupa e avisa.
	 */
	earliestOn: CivilDate;
	/** O Rito não achou prazo claro: é uma publicação para ler, com data provisória. */
	needsReading: boolean;
	caseId: string | null;
	/** Publicação de onde saiu. Nulo se foi criado à mão. */
	noticeId: string | null;
	cnjNumber: string | null;
	/** Aviso que o usuário precisa ver junto da data, por exemplo calendário oficial ausente. */
	warnings: string[];
}

export interface DeadlineComputation {
	publishedOn: CivilDate;
	/** Primeiro dia contado. */
	startsOn: CivilDate;
	dueOn: CivilDate;
	/** Dias pulados e o motivo, para conferência humana. */
	skipped: { date: CivilDate; reason: string }[];
	warnings: string[];
	/** `false` se faltou calendário oficial do tribunal para algum ano da contagem. */
	officialCalendar: boolean;
}

export interface DeadlinesApi {
	/** Data de publicação: primeiro dia útil depois da disponibilização no DJEN. */
	publicationDate(
		ctx: RequestContext,
		input: { courtCode: string; availableOn: CivilDate },
	): Promise<{ publishedOn: CivilDate; warnings: string[] }>;
	compute(
		ctx: RequestContext,
		input: {
			courtCode: string;
			/** Informe um dos dois. */
			availableOn?: CivilDate;
			publishedOn?: CivilDate;
			days: number;
			counting: z.output<typeof countingRule>;
			/** Dobra o prazo (Fazenda, Ministério Público, Defensoria). */
			doubled?: boolean;
			/** Se o recesso de 20/12 a 20/01 suspende. Sem informar, vale a regra do tipo de contagem. */
			recess?: "suspends" | "runs";
			/** Cidade, para considerar feriado municipal cadastrado pelo escritório. */
			locality?: string;
		},
	): Promise<DeadlineComputation>;
	/** `proposed` e `open` com `earliestOn` até `until`, incluindo os vencidos. */
	listPending(
		ctx: RequestContext,
		input: { until: CivilDate },
	): Promise<DeadlineSummary[]>;
	listByCase(ctx: RequestContext, caseId: string): Promise<DeadlineSummary[]>;
}

const deadlineEvent = z.object({
	deadlineId: z.uuid(),
	caseId: z.uuid().nullable(),
	title: z.string(),
	dueOn: civilDate,
	/** Ver `DeadlineSummary`. */
	earliestOn: civilDate,
	needsReading: z.boolean(),
	/** Disponibilização da publicação de onde saiu. Nulo se foi criado à mão. */
	noticeAvailableOn: civilDate.nullable(),
});
export const deadlineProposed = defineEvent(
	"deadlines.deadline_proposed",
	deadlineEvent,
);
export const deadlineConfirmed = defineEvent(
	"deadlines.deadline_confirmed",
	deadlineEvent,
);
/** Data, título ou caso alterado, prazo dispensado ou reaberto. Quem guarda cópia precisa atualizar. */
export const deadlineChanged = defineEvent(
	"deadlines.deadline_changed",
	deadlineEvent.extend({ status: deadlineStatus, previousDueOn: civilDate }),
);
export const deadlineCompleted = defineEvent(
	"deadlines.deadline_completed",
	deadlineEvent,
);
