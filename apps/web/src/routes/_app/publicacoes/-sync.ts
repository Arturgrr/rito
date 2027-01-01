import { z } from "zod";
import { formatCivilDate } from "@/lib/format.ts";
import { describeInstant } from "@/lib/relative-date.ts";
import type { SyncOverview } from "./-queries.ts";

export interface SyncSummary {
	/** Só com `true` a tela pode dizer que não há nada novo. */
	reliable: boolean;
	title: string;
	/** O que isso significa para a pessoa. Quando está tudo certo, só o período lido. */
	message: string | null;
	/** O que falta ou falhou, em palavras simples. */
	detail: string | null;
	/** O que resolve primeiro. Pedir outra consulta só adianta quando a consulta é o problema. */
	fix: "sync" | "register-oab" | "read-details" | null;
}

const MAY_BE_MISSING =
	"Pode haver publicação nova que ainda não aparece aqui. Enquanto isso, confira no site do DJEN.";

/**
 * O DJEN é consultado várias vezes por dia. Sucesso mais antigo que isto não garante nada, mesmo que o
 * servidor diga `ok`: acontece com OAB reativada, antes da primeira consulta nova.
 */
const MAX_AGE_MS = 26 * 3_600_000;

type Target = SyncOverview["targets"][number];

const isRecent = (lastSuccessAt: string, now: Date) =>
	now.getTime() - Date.parse(lastSuccessAt) <= MAX_AGE_MS;

/** Situação de uma OAB ou processo. A mesma regra vale para o aviso geral e para a lista de consultas. */
export function targetStatus(
	{ source, status, lastSuccessAt }: Target,
	now: Date = new Date(),
): Target["status"] {
	if (source !== "djen" || status !== "ok") return status;
	if (!lastSuccessAt) return "never_ran";
	return isRecent(lastSuccessAt, now) ? "ok" : "late";
}

/** "MG:123456" vira "OAB/MG 123456". */
export const describeOab = (key: string) => `OAB/${key.replace(":", " ")}`;

/** O código do erro só serve para quem programa. */
export const plainError = (error: string) =>
	error.replace(/\s*\(HTTP \d+\)/g, "");

/** Dias que o DJEN se recusa a entregar: o resto foi lido. */
export const describeStuckDays = (days: readonly string[]) =>
	`Falta ler: ${days.map(formatCivilDate).join(", ")}.`;

const list = new Intl.ListFormat("pt-BR", { type: "conjunction" });

/** "da OAB/MG 123456 e de 2 processos" */
function nameTargets(targets: readonly Target[]): string {
	const proceedings = targets.filter(({ kind }) => kind !== "oab").length;
	return list.format([
		...targets
			.filter(({ kind }) => kind === "oab")
			.map(({ key }) => `da ${describeOab(key)}`),
		...(proceedings > 0
			? [proceedings === 1 ? "de 1 processo" : `de ${proceedings} processos`]
			: []),
	]);
}

/** O que falta ou falhou no DJEN. A explicação do servidor conta consultas e cita códigos de erro. */
function describeTrouble(
	targets: readonly Target[],
	{ status, problems }: { status: Target["status"]; problems: number },
	now: Date,
): string | null {
	const having = (wanted: Target["status"]) =>
		targets.filter((target) => targetStatus(target, now) === wanted);
	const failing = having("failing");
	const broken = failing.filter(({ stuckDays }) => stuckDays.length === 0);
	const late = having("late");
	const first = having("never_ran");
	const stuckDays = [
		...new Set(targets.flatMap((target) => target.stuckDays)),
	].sort();
	const error = broken.find(({ lastError }) => lastError)?.lastError;
	const sentences = [
		// O servidor acusa falha, mas nenhuma consulta falhou: ele não soube o que consultar.
		status === "failing" &&
			failing.length === 0 &&
			problems === 0 &&
			"O Rito não conseguiu saber quais OABs e processos consultar.",
		broken.length > 0 && `A consulta ${nameTargets(broken)} está falhando.`,
		error && plainError(error),
		stuckDays.length > 0 &&
			`${describeStuckDays(stuckDays)} O DJEN não mostrou as publicações ${stuckDays.length === 1 ? "desse dia" : "desses dias"}.`,
		late.length > 0 && `A consulta ${nameTargets(late)} está atrasada.`,
		first.length > 0 &&
			`A primeira consulta ${nameTargets(first)} ainda não terminou.`,
	].filter((sentence) => typeof sentence === "string" && sentence !== "");
	return sentences.join(" ") || null;
}

/**
 * Situação do DJEN em uma frase. O DataJud fica de fora: ele só complementa os andamentos, com semanas de
 * atraso, e não diz nada sobre publicação.
 */
export function summarizeSync(
	overview: SyncOverview,
	now: Date = new Date(),
): SyncSummary {
	const djen = overview.sources.find(({ source }) => source === "djen");
	if (!djen) {
		return {
			reliable: false,
			title: "Não dá para saber se o DJEN foi consultado",
			message: MAY_BE_MISSING,
			detail: null,
			fix: "sync",
		};
	}
	const { status, lastSuccessAt } = djen;
	// Só a consulta pela OAB acha processo que ainda não está no Rito. Sem ela, nada mais importa.
	if (overview.coverage !== "oab") {
		return {
			reliable: false,
			title:
				overview.coverage === "none"
					? "O Rito ainda não está buscando publicações"
					: "O Rito só busca publicações dos processos já cadastrados",
			message:
				"Cadastre a sua OAB para o Rito achar as publicações em seu nome. Até lá, confira no site do DJEN.",
			detail: null,
			fix: "register-oab",
		};
	}
	const lastTime = lastSuccessAt ? describeInstant(lastSuccessAt, now) : null;
	const targets = overview.targets.filter(({ source }) => source === "djen");
	const problems = overview.problems.filter(({ source }) => source === "djen");

	const recent = lastSuccessAt !== null && isRecent(lastSuccessAt, now);
	const detail = describeTrouble(
		targets,
		{ status, problems: problems.length },
		now,
	);

	if (status === "ok" && recent && problems.length === 0) {
		const from = coveredFrom(overview);
		return {
			reliable: true,
			title: `DJEN consultado ${lastTime}, sem falhas`,
			message: from && `Lido desde ${formatCivilDate(from)}.`,
			detail: null,
			fix: null,
		};
	}
	if (status === "never_ran" || (status === "ok" && !lastTime)) {
		return {
			reliable: false,
			title: "A primeira consulta ao DJEN ainda não terminou",
			message: MAY_BE_MISSING,
			detail,
			fix: "sync",
		};
	}
	if (
		problems.length > 0 &&
		targets.every((target) => target.status === "ok")
	) {
		return {
			reliable: false,
			...describeProblems(problems),
			detail: null,
			fix: "read-details",
		};
	}
	return {
		reliable: false,
		title: lastTime
			? `Última consulta completa ao DJEN: ${lastTime}`
			: "O DJEN ainda não foi consultado por completo",
		message: MAY_BE_MISSING,
		detail,
		// Publicação que sumiu segura a consulta até alguém conferir; pedir outra não resolve.
		fix: problems.length > 0 ? "read-details" : "sync",
	};
}

/** Início do período lido. Com mais de uma OAB vale o mais recente: só dali em diante todas foram lidas. */
function coveredFrom({ targets }: SyncOverview): string | null {
	const starts = targets
		.filter(({ source, kind }) => source === "djen" && kind === "oab")
		.map((target) => target.coveredFrom);
	return starts.includes(null) ? null : (starts.sort().at(-1) ?? null);
}

const PROBLEMS: Record<
	SyncOverview["problems"][number]["kind"],
	{ one: string; many: string; message: string }
> = {
	unreadable: {
		one: "publicação do DJEN não pôde ser lida",
		many: "publicações do DJEN não puderam ser lidas",
		message:
			"O Rito recebeu, mas não entendeu o conteúdo. Pode ser uma publicação sua: confira no site do tribunal.",
	},
	missing: {
		one: "publicação sumiu do DJEN",
		many: "publicações sumiram do DJEN",
		message:
			"O Rito já tinha recebido, mas o DJEN deixou de mostrar. Ela continua no Rito, com os prazos: confira no site do tribunal.",
	},
	not_yours: {
		one: "publicação ficou de fora por parecer de outra pessoa",
		many: "publicações ficaram de fora por parecerem de outra pessoa",
		message:
			"O número da OAB é igual ao seu, mas a letra e o nome são diferentes. Confira se não é sua.",
	},
};

function describeProblems(problems: SyncOverview["problems"]): {
	title: string;
	message: string;
} {
	const total = problems.length;
	const [kind, other] = new Set(problems.map((problem) => problem.kind));
	if (!kind || other) {
		return {
			title: `${total} publicações do DJEN para conferir`,
			message:
				"Cada uma ficou pendente por um motivo. Pode haver publicação sua entre elas.",
		};
	}
	const { one, many, message } = PROBLEMS[kind];
	return { title: `${total} ${total === 1 ? one : many}`, message };
}

const missingNotice = z.object({
	courtCode: z.string(),
	cnjNumber: z.string().nullable(),
	availableOn: z.iso.date(),
	court: z.string().nullable(),
});

const leftOutNotice = z.object({
	tribunal: z.string(),
	processo: z.string().nullable(),
	disponibilizacao: z.iso.date(),
	orgao: z.string().nullable(),
	texto: z.string(),
});

function parseRaw<Shape extends z.ZodType>(shape: Shape, raw: string) {
	try {
		return shape.safeParse(JSON.parse(raw)).data ?? null;
	} catch {
		return null;
	}
}

/** O que o Rito sabe da publicação que sumiu. `null` se o registro vier em outro formato. */
export const parseMissing = (raw: string) => parseRaw(missingNotice, raw);

/** A publicação deixada de fora por parecer de outra pessoa. `null` se veio cortada: era longa demais. */
export const parseLeftOut = (raw: string) => parseRaw(leftOutNotice, raw);
