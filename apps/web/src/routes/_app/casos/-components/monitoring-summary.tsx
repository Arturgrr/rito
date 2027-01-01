import { Notice } from "@rito/ui/components/notice";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { syncQuery } from "../../publicacoes/-queries.ts";
import { describeMonitoring } from "../-monitoring.ts";

/** Diz o que será procurado nos tribunais, pela situação real das consultas. */
export function MonitoringSummary() {
	const sync = useQuery(syncQuery);
	if (sync.isPending) {
		return (
			<p role="status" className="text-muted-foreground">
				Verificando o que o Rito está consultando…
			</p>
		);
	}
	if (sync.isError) {
		return (
			<Notice tone="warning">
				Não foi possível saber o que o Rito está consultando agora.
			</Notice>
		);
	}
	const { notices, movements, healthy } = describeMonitoring(sync.data);
	if (healthy) {
		return (
			<div className="text-muted-foreground">
				<p>{notices}</p>
				<p>{movements}</p>
			</div>
		);
	}
	return (
		<Notice tone="warning">
			<p>{notices}</p>
			<p>{movements}</p>
			<Link
				to="/publicacoes/consultas"
				className="text-primary underline underline-offset-4 hover:no-underline"
			>
				Ver consultas aos tribunais
			</Link>
		</Notice>
	);
}
