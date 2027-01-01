import type { SyncStatus } from "@rito/contracts";
import { whenText } from "../text.ts";

export const SOURCE_NAMES: Record<SyncStatus["source"], string> = {
	djen: "DJEN",
	datajud: "DataJud",
	eproc: "eproc",
	pje: "PJe",
};

/**
 * Frase simples para quem não é da área técnica. `null` se não há problema. Fonte opcional que nunca rodou
 * (DataJud sem chave, por exemplo) não é problema: um alarme falso por dia ensinaria a ignorar o do DJEN.
 */
export function syncProblemText(status: SyncStatus): string | null {
	const name = SOURCE_NAMES[status.source];
	if (status.status === "ok") return null;
	if (status.status === "never_ran") {
		if (status.source !== "djen") return null;
		return `O ${name} ainda não foi consultado nenhuma vez.${status.detail ? ` ${status.detail.slice(0, 200)}` : ""}`;
	}
	const since = status.lastSuccessAt
		? `desde ${whenText(new Date(status.lastSuccessAt))}`
		: "por completo";
	return `Não consegui consultar o ${name} ${since}. Pode haver novidade que o Rito ainda não viu: confira no site.`;
}
