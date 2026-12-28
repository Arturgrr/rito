import { Badge } from "@rito/ui/components/badge";
import { Button } from "@rito/ui/components/button";
import { Card } from "@rito/ui/components/card";
import { Notice } from "@rito/ui/components/notice";
import { Pagination } from "@rito/ui/components/pagination";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useState } from "react";
import { QueryView } from "@/components/query-view.tsx";
import { formatCivilDate } from "@/lib/format.ts";
import { caseNoticesQuery } from "../-queries.ts";

/** Publicação sem tratar não pode ficar escondida atrás de uma aba. */
export function PendingNotices({
	caseId,
	onOpen,
}: {
	caseId: string;
	onOpen: () => void;
}) {
	const pending = useQuery(
		caseNoticesQuery(caseId, { page: 1, pageSize: 1, handled: "false" }),
	);
	if (pending.data === undefined && !pending.isError) return null;
	const total = pending.data?.total;
	if (total === 0 && !pending.isError) return null;
	return (
		<Notice
			tone="warning"
			title={
				total === undefined || pending.isError
					? "Não foi possível conferir se há publicação sem tratar"
					: total === 1
						? "1 publicação deste caso ainda não foi tratada"
						: `${total} publicações deste caso ainda não foram tratadas`
			}
		>
			{pending.isError ? (
				<Button
					variant="outline"
					size="sm"
					pending={pending.isFetching}
					onClick={() => void pending.refetch()}
				>
					Tentar de novo
				</Button>
			) : (
				<Button variant="outline" size="sm" onClick={onOpen}>
					Ver publicações
				</Button>
			)}
		</Notice>
	);
}

export function CaseNotices({ caseId }: { caseId: string }) {
	const [page, setPage] = useState(1);
	const notices = useQuery(caseNoticesQuery(caseId, { page }));
	return (
		<Card>
			<QueryView query={notices} onPageChange={setPage}>
				{({ items, pageSize, total }) =>
					items.length === 0 ? (
						<p className="text-muted-foreground">
							Nenhuma publicação ligada a este caso até agora.
						</p>
					) : (
						<div>
							<ul className="divide-y">
								{items.map((notice) => (
									<li key={notice.id} className="py-4 first:pt-0 last:pb-0">
										<div className="flex flex-wrap items-center gap-x-3 gap-y-1">
											<Link
												to="/publicacoes"
												search={{ id: notice.id }}
												className="text-primary font-medium underline underline-offset-4 hover:no-underline"
											>
												{notice.kind} de {formatCivilDate(notice.publishedOn)}
											</Link>
											<NoticeStatus notice={notice} />
										</div>
										<p className="text-muted-foreground">
											{[notice.courtCode, notice.court]
												.filter(Boolean)
												.join(", ")}
										</p>
										<p className="mt-1 line-clamp-3 max-w-prose wrap-anywhere">
											{notice.excerpt}
										</p>
									</li>
								))}
							</ul>
							<Pagination
								page={page}
								pageSize={pageSize}
								total={total}
								onPageChange={setPage}
							/>
						</div>
					)
				}
			</QueryView>
		</Card>
	);
}

function NoticeStatus({
	notice,
}: {
	notice: { status: "active" | "cancelled"; handled: boolean };
}) {
	return (
		<>
			{notice.status === "cancelled" && (
				<Badge tone="danger">Cancelada pelo tribunal</Badge>
			)}
			{notice.handled ? (
				<Badge tone="success">Tratada</Badge>
			) : (
				<Badge tone="warning">Falta tratar</Badge>
			)}
		</>
	);
}
