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
	/** Explicação do servidor. */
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
	const { status, lastSuccessAt, detail } = djen;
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
			detail,
			fix: "register-oab",
		};
	}
	const lastTime = lastSuccessAt ? describeInstant(lastSuccessAt, now) : null;
	const targets = overview.targets.filter(({ source }) => source === "djen");
	const problems = overview.problems.filter(({ source }) => source === "djen");

	const recent =
		lastSuccessAt !== null &&
		now.getTime() - Date.parse(lastSuccessAt) <= MAX_AGE_MS;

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

function describeProblems(problems: SyncOverview["problems"]): {
	title: string;
	message: string;
} {
	const total = problems.length;
	const missing = problems.filter(({ kind }) => kind === "missing").length;
	if (missing === 0) {
		return {
			title:
				total === 1
					? "1 publicação do DJEN não pôde ser lida"
					: `${total} publicações do DJEN não puderam ser lidas`,
			message:
				"O Rito recebeu, mas não entendeu o conteúdo. Pode ser uma publicação sua: confira no site do tribunal.",
		};
	}
	if (missing === total) {
		return {
			title:
				total === 1
					? "1 publicação sumiu do DJEN"
					: `${total} publicações sumiram do DJEN`,
			message:
				"O Rito já tinha recebido, mas o DJEN deixou de mostrar. Ela continua no Rito, com os prazos: confira no site do tribunal.",
		};
	}
	return {
		title: `${total} publicações do DJEN para conferir`,
		message:
			"Algumas o Rito não conseguiu ler; outras o DJEN deixou de mostrar. Confira no site do tribunal.",
	};
}

const missingNotice = z.object({
	courtCode: z.string(),
	cnjNumber: z.string().nullable(),
	availableOn: z.iso.date(),
	court: z.string().nullable(),
});

/** O que o Rito sabe da publicação que sumiu. `null` se o registro vier em outro formato. */
export function parseMissing(raw: string) {
	try {
		return missingNotice.safeParse(JSON.parse(raw)).data ?? null;
	} catch {
		return null;
	}
}
