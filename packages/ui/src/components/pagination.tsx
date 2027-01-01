import { Button } from "@rito/ui/components/button";
import { ChevronLeftIcon, ChevronRightIcon } from "lucide-react";

/** Rodapé das listas da API (`page`, `pageSize`, `total`). Some quando tudo cabe em uma página. */
function Pagination({
	page,
	pageSize,
	total,
	onPageChange,
}: {
	page: number;
	pageSize: number;
	total: number;
	onPageChange: (page: number) => void;
}) {
	const pages = Math.max(1, Math.ceil(total / pageSize));
	if (pages === 1 && page === 1) return null;
	const first = Math.min((page - 1) * pageSize + 1, total);
	const last = Math.min(page * pageSize, total);
	return (
		<nav
			aria-label="Páginas"
			className="mt-4 flex flex-wrap items-center justify-between gap-3"
		>
			<p aria-live="polite" className="text-muted-foreground">
				{first} a {last} de {total}
			</p>
			<div className="flex gap-2">
				<Button
					variant="outline"
					disabled={page <= 1}
					onClick={() => onPageChange(page - 1)}
				>
					<ChevronLeftIcon aria-hidden />
					Anterior
				</Button>
				<Button
					variant="outline"
					disabled={page >= pages}
					onClick={() => onPageChange(page + 1)}
				>
					Próxima
					<ChevronRightIcon aria-hidden />
				</Button>
			</div>
		</nav>
	);
}

export { Pagination };
