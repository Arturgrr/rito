import { Link } from "@tanstack/react-router";
import { formatCivilDate, formatCnj } from "@/lib/format.ts";
import type { ListSearch, NoticeItem } from "../-queries.ts";
import { NoticeBadges } from "./notice-badges.tsx";

/** Linha de publicação que abre o texto inteiro. `caseTitle` vem de quem monta a lista. */
export function NoticeRow({
	notice,
	caseTitle,
	listSearch = {},
	showWaiting = false,
}: {
	notice: NoticeItem;
	caseTitle: string | null;
	/** Filtros atuais, para a volta cair na mesma lista. */
	listSearch?: ListSearch;
	/** Em lista só de publicações esperando decisão, repetir isso em cada uma não ajuda. */
	showWaiting?: boolean;
}) {
	return (
		<li>
			<Link
				to="/publicacoes"
				search={{ ...listSearch, id: notice.id }}
				className="hover:bg-accent focus-visible:ring-ring/50 -mx-3 block space-y-1.5 rounded-lg px-3 py-4 outline-none focus-visible:ring-3"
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
					{notice.caseId ? caseTitle : "Sem caso vinculado."}
				</p>
				<p className="line-clamp-2 wrap-anywhere">{notice.excerpt}</p>
				<div className="flex flex-wrap gap-2 empty:hidden">
					<NoticeBadges notice={notice} showWaiting={showWaiting} />
				</div>
			</Link>
		</li>
	);
}
