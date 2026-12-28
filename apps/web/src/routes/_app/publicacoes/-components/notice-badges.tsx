import { Badge } from "@rito/ui/components/badge";
import type { NoticeItem } from "../-queries.ts";

export function NoticeBadges({
	notice,
	showWaiting = true,
}: {
	notice: Pick<
		NoticeItem,
		| "status"
		| "handled"
		| "republicationOf"
		| "origin"
		| "secret"
		| "ownershipDoubtful"
	>;
	showWaiting?: boolean;
}) {
	return (
		<>
			{notice.status === "cancelled" && (
				<Badge tone="danger">Cancelada pelo tribunal</Badge>
			)}
			{notice.handled && <Badge tone="success">Tratada</Badge>}
			{!notice.handled && showWaiting && (
				<Badge tone="warning">Esperando decisão</Badge>
			)}
			{notice.ownershipDoubtful && (
				<Badge tone="warning">Confira se é sua</Badge>
			)}
			{notice.republicationOf && <Badge tone="info">Publicada de novo</Badge>}
			{notice.secret && <Badge>Segredo de justiça</Badge>}
			{notice.origin === "manual" && <Badge>Cadastrada à mão</Badge>}
		</>
	);
}
