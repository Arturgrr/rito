import type { SyncOverview } from "../publicacoes/-queries.ts";

export interface Monitoring {
	notices: string;
	movements: string;
	/** Tudo o que se promete aqui está funcionando agora. */
	healthy: boolean;
}

/**
 * O que o Rito vai mesmo procurar de um processo acompanhado. DJEN traz publicação; DataJud, andamento. O
 * DataJud pode estar desligado no servidor, e então prometer andamento seria mentira.
 */
export function describeMonitoring(sync: SyncOverview): Monitoring {
	const stateOf = (name: "djen" | "datajud") =>
		sync.sources.find(({ source }) => source === name);
	const broken = (status: string | undefined) =>
		status === undefined || status === "failing" || status === "late";

	const djen = stateOf("djen");
	const datajud = stateOf("datajud");
	const datajudInUse =
		datajud !== undefined &&
		(datajud.status !== "never_ran" ||
			sync.targets.some(({ source }) => source === "datajud"));

	const notices = broken(djen?.status)
		? "Publicações: o Rito procura no DJEN, mas as consultas estão com problema agora."
		: "Publicações: o Rito procura no DJEN todos os dias.";
	const movements = !datajudInUse
		? `Andamentos: sem consulta ao DataJud agora. ${datajud?.detail ?? ""}`.trim()
		: broken(datajud.status)
			? "Andamentos: o Rito procura no DataJud, mas as consultas estão com problema agora."
			: "Andamentos: o Rito procura no DataJud, que atrasa dias ou semanas e não tem todos os tribunais.";
	return {
		notices,
		movements,
		healthy: !broken(djen?.status) && datajudInUse && !broken(datajud.status),
	};
}
