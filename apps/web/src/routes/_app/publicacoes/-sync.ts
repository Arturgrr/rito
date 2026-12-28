import { describeInstant } from "@/lib/relative-date.ts";
import type { SyncOverview } from "./-queries.ts";

export interface SyncSummary {
	/** Só com `true` a tela pode dizer que não há nada novo. */
	reliable: boolean;
	title: string;
	/** O que isso significa para a pessoa. Vazio quando está tudo certo. */
	message: string | null;
	/** Explicação do servidor. */
	detail: string | null;
	/** O que resolve: pedir outra consulta só adianta quando a consulta é o problema. */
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
	const lastTime = lastSuccessAt ? describeInstant(lastSuccessAt, now) : null;
	const targets = overview.targets.filter(({ source }) => source === "djen");
	const unread = overview.problems.filter(({ source }) => source === "djen");

	const recent =
		lastSuccessAt !== null &&
		now.getTime() - Date.parse(lastSuccessAt) <= MAX_AGE_MS;

	if (status === "ok" && recent && unread.length === 0) {
		return {
			reliable: true,
			title: `DJEN consultado ${lastTime}, sem falhas`,
			message: null,
			detail: null,
			fix: null,
		};
	}
	if (status === "never_ran" || (status === "ok" && !lastTime)) {
		return targets.length === 0
			? {
					reliable: false,
					title: "O Rito ainda não está buscando publicações",
					message: "Até lá, publicação nova não aparece aqui.",
					detail,
					fix: "register-oab",
				}
			: {
					reliable: false,
					title: "A primeira consulta ao DJEN ainda não terminou",
					message: MAY_BE_MISSING,
					detail,
					fix: "sync",
				};
	}
	const onlyUnread =
		unread.length > 0 && targets.every((target) => target.status === "ok");
	if (onlyUnread) {
		return {
			reliable: false,
			title:
				unread.length === 1
					? "1 publicação do DJEN não pôde ser lida"
					: `${unread.length} publicações do DJEN não puderam ser lidas`,
			message:
				"O Rito recebeu, mas não entendeu o conteúdo. Pode ser uma publicação sua: confira no site do tribunal.",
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
		fix: "sync",
	};
}
