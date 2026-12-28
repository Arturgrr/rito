import {
	type CivilDate,
	civilDate,
	defineEvent,
	type RequestContext,
} from "@rito/module-kit";
import { z } from "zod";
import { cnjNumber, courtCode } from "./cases.ts";

export const courtSource = z.enum(["djen", "datajud", "eproc", "pje"]);

export interface NoticeSummary {
	id: string;
	courtCode: string;
	cnjNumber: string | null;
	caseId: string | null;
	availableOn: CivilDate;
	publishedOn: CivilDate;
	kind: string;
	/** Uma pessoa já leu e decidiu o que fazer. */
	handled: boolean;
	excerpt: string;
}

export interface SyncStatus {
	source: z.output<typeof courtSource>;
	status: "ok" | "late" | "failing" | "never_ran";
	lastSuccessAt: string | null;
	detail: string | null;
}

export interface CourtsApi {
	listUnhandledNotices(
		ctx: RequestContext,
		limit: number,
	): Promise<NoticeSummary[]>;
	/** Diz se dá para confiar que não há publicação nova. */
	syncStatus(ctx: RequestContext): Promise<SyncStatus[]>;
}

const noticeEvent = z.object({
	noticeId: z.uuid(),
	courtCode,
	cnjNumber: cnjNumber.nullable(),
	proceedingId: z.uuid().nullable(),
	caseId: z.uuid().nullable(),
	availableOn: civilDate,
	publishedOn: civilDate,
	/** Tipo informado pelo tribunal, por exemplo "Intimação". */
	kind: z.string(),
	/** Órgão julgador. */
	court: z.string().nullable(),
	/** Texto sem HTML, para o módulo de prazos procurar o prazo. */
	text: z.string(),
	/** Tem sinal de segredo de justiça. O agente de IA só vê se uma pessoa liberar o caso, já como sigiloso. */
	secret: z.boolean(),
	/** Repete outra publicação do mesmo ato. Pode reabrir o prazo, então nunca é descartada. */
	republicationOf: z.uuid().nullable(),
});

/** Publicação nova no DJEN. Sai uma vez por comunicação, mesmo que a advogada tenha várias OABs. */
export const noticeReceived = defineEvent(
	"courts.notice_received",
	noticeEvent,
);

/**
 * O tribunal alterou ou cancelou uma publicação já anunciada. Os dados são os novos. Prazo já decidido por
 * uma pessoa não muda sozinho: ela é avisada e decide.
 */
export const noticeChanged = defineEvent(
	"courts.notice_changed",
	noticeEvent.extend({
		change: z.enum(["rectified", "cancelled", "reactivated"]),
		reason: z.string().nullable(),
	}),
);

/** Publicação ligada a um caso, trocada de caso ou desligada (`caseId` nulo). */
export const noticeLinked = defineEvent(
	"courts.notice_linked",
	z.object({
		noticeId: z.uuid(),
		caseId: z.uuid().nullable(),
		proceedingId: z.uuid().nullable(),
		/** Falso quando a ligação veio do número do processo, e desfaz a escolha anterior de uma pessoa. */
		chosenByPerson: z.boolean(),
		secret: z.boolean(),
	}),
);

/**
 * Uma pessoa marcou a publicação como tratada e decidiu, na mesma confirmação, o que fazer com o que ninguém
 * confirmou: nada, dispensar só o item "Analisar publicação", ou dispensar toda sugestão (o que ela já tinha
 * resolvido antes de usar o Rito). Prazo confirmado nunca muda por aqui.
 */
export const noticeHandled = defineEvent(
	"courts.notice_handled",
	z.object({
		noticeId: z.uuid(),
		dismiss: z.enum(["nothing", "readings", "suggestions"]),
	}),
);

export const syncFailing = defineEvent(
	"courts.sync_failing",
	z.object({
		source: courtSource,
		since: z.iso.datetime({ offset: true }),
		detail: z.string(),
	}),
);
export const syncRecovered = defineEvent(
	"courts.sync_recovered",
	z.object({ source: courtSource }),
);
