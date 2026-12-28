import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { formatCivilDate, formatCnj } from "@/lib/format.ts";
import type { ListSearch, NoticeItem } from "../-queries.ts";
import { NoticeBadges } from "./notice-badges.tsx";

/** Linha de publicação que abre o texto inteiro. */
export function NoticeRow({
	notice,
	listSearch = {},
	showWaiting = false,
	children,
}: {
	notice: NoticeItem;
	/** Filtros atuais, para a volta cair na mesma lista. */
	listSearch?: ListSearch;
	/** Em lista só de publicações esperando decisão, repetir isso em cada uma não ajuda. */
	showWaiting?: boolean;
	/** Marca que só faz sentido na tela que mostra a linha. */
	children?: ReactNode;
}) {
	return (
		<li>
			<Link
				to="/publicacoes"
				search={{ ...listSearch, id: notice.id }}
				className="hover:bg-accent focus-visible:ring-ring -mx-3 block space-y-1.5 rounded-lg px-3 py-3.5 outline-none focus-visible:ring-3"
			>
				<div className="flex flex-wrap items-baseline justify-between gap-x-4">
					<p className="font-semibold">
						{notice.kind}, {notice.courtCode}
					</p>
					<p className="text-muted-foreground tabular-nums">
						disponibilizada em {formatCivilDate(notice.availableOn)}
					</p>
				</div>
				<p className="text-muted-foreground wrap-anywhere">
					{notice.cnjNumber
						? formatCnj(notice.cnjNumber)
						: "Sem número de processo"}
					{". "}
					{notice.caseId ? notice.caseTitle : "Sem caso vinculado."}
				</p>
				<p className="line-clamp-2 wrap-anywhere">{notice.excerpt}</p>
				<div className="flex flex-wrap gap-2 empty:hidden">
					{children}
					<NoticeBadges notice={notice} showWaiting={showWaiting} />
				</div>
			</Link>
		</li>
	);
}
