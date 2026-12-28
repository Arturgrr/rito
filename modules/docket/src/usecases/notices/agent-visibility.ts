import type { CasesApi } from "@rito/contracts";
import { type RequestContext, systemContext } from "@rito/module-kit";
import type { NoticeRecord } from "../../repositories/notice-repository.ts";

/** `withheld`: o autor só pode saber que a publicação existe, e o resto da linha já vem apagado. */
export interface NoticeView {
	notice: NoticeRecord;
	withheld: boolean;
}

/** O que o agente recebe no lugar do conteúdo de publicação sem caso. */
const WITHHELD =
	"Publicação ainda sem caso, então ninguém disse se o assunto é sigiloso. Peça à pessoa para vincular a publicação a um caso na tela do Rito; depois disso o conteúdo aparece aqui.";

/**
 * O que este agente de IA pode ver; `null` é nem saber que existe. Se `cases` falhar, o erro sobe e nada
 * aparece: na dúvida, oculta.
 */
export function agentVisibility(cases: CasesApi, ctx: RequestContext) {
	const system = systemContext(ctx.tenantId, "courts.visibility");
	const byCase = new Map<string, Promise<boolean>>();
	const byCnj = new Map<string, Promise<"visible" | "hidden" | "unknown">>();

	const caseVisible = (id: string) =>
		remember(byCase, id, async () =>
			(await cases.getByIds(ctx, [id])).some((row) => row.id === id),
		);
	const cnjVisibility = (cnj: string) =>
		remember(byCnj, cnj, async () => {
			if (await cases.findProceedingByCnj(ctx, cnj)) return "visible";
			// Some para o agente mas existe para o sistema: é de caso sigiloso não liberado.
			return (await cases.findProceedingByCnj(system, cnj))
				? "hidden"
				: "unknown";
		});

	return async (notice: NoticeRecord): Promise<NoticeView | null> => {
		if (notice.caseId && !(await caseVisible(notice.caseId))) return null;
		const proceeding = notice.cnjNumber
			? await cnjVisibility(notice.cnjNumber)
			: "unknown";
		if (proceeding === "hidden") return null;
		// Segredo só aparece depois que o caso foi fechado: se está visível, uma pessoa liberou.
		const released =
			notice.proceedingId !== null && notice.sealReportedAt !== null;
		if (notice.secret && !released) return null;
		return notice.caseId
			? { notice, withheld: false }
			: { notice: withhold(notice), withheld: true };
	};
}

/** Apaga tudo o que diz de que se trata: ficam datas, tribunal e situação. */
const withhold = (notice: NoticeRecord): NoticeRecord => ({
	...notice,
	cnjNumber: null,
	rawNumber: null,
	kind: "Publicação",
	documentType: null,
	className: null,
	medium: null,
	court: null,
	link: null,
	dateWarnings: [],
	text: WITHHELD,
});

function remember<T>(
	cache: Map<string, Promise<T>>,
	key: string,
	load: () => Promise<T>,
): Promise<T> {
	const known = cache.get(key);
	if (known) return known;
	const loading = load();
	cache.set(key, loading);
	return loading;
}
