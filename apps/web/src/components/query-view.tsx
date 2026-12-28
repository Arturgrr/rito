import { Button, buttonVariants } from "@rito/ui/components/button";
import { Notice } from "@rito/ui/components/notice";
import { ErrorState, LoadingState } from "@rito/ui/components/states";
import { cn } from "@rito/ui/lib/utils";
import type { UseQueryResult } from "@tanstack/react-query";
import { Link, useLocation } from "@tanstack/react-router";
import { type ReactNode, useEffect } from "react";
import { DAILY, OFFICE, SETTINGS } from "@/components/shell/navigation.ts";
import { ApiError, errorMessage, isSignedOut } from "@/lib/api.ts";
import { pageBeyondEnd } from "@/lib/page-beyond-end.ts";

/**
 * Mostra uma consulta da API em qualquer situação: carregando, falhou, não existe mais, pronta, ou pronta
 * mas desatualizada. Falha nunca vira lista vazia, que a pessoa leria como "nada novo".
 */
export function QueryView<Data>({
	query,
	loading,
	onPageChange,
	children,
}: {
	query: UseQueryResult<Data>;
	/** Esqueleto da tela, se o "Carregando…" padrão fizer o conteúdo pular. */
	loading?: ReactNode;
	/**
	 * Obrigatório em lista com páginas: a mesma função do `Pagination`. Se a página pedida ficou depois do
	 * fim (o último item dela saiu, ou o endereço é antigo), volta para a última que existe.
	 */
	onPageChange?: (page: number) => void;
	children: (data: Data) => ReactNode;
}) {
	// Enquanto `isPlaceholderData`, os números são da página anterior.
	const lastPage =
		onPageChange && !query.isPlaceholderData ? pageBeyondEnd(query.data) : null;
	// biome-ignore lint/correctness/useExhaustiveDependencies: a função muda a cada render; só a página importa
	useEffect(() => {
		if (lastPage !== null) onPageChange?.(lastPage);
	}, [lastPage]);

	if (query.data === undefined) {
		if (!query.isError) return loading ?? <LoadingState />;
		return query.error instanceof ApiError &&
			query.error.code === "not_found" ? (
			<NotFound message={query.error.message} />
		) : (
			<ErrorState
				message={errorMessage(query.error)}
				onRetry={() => void query.refetch()}
			/>
		);
	}
	if (lastPage !== null) return loading ?? <LoadingState />;
	return (
		<>
			{query.isError && (
				<Notice
					tone="warning"
					title="Estes dados podem estar desatualizados"
					className="mb-4"
				>
					{/* Sessão vencida: quem diz o que fazer é `SessionExpired`. */}
					{!isSignedOut(query.error) && (
						<>
							<p>{errorMessage(query.error)}</p>
							<Button
								variant="outline"
								size="sm"
								pending={query.isFetching}
								onClick={() => void query.refetch()}
							>
								Tentar de novo
							</Button>
						</>
					)}
				</Notice>
			)}
			{children(query.data)}
		</>
	);
}

/** Tentar de novo não traz de volta o que foi removido; o caminho é a lista. */
function NotFound({ message }: { message: string }) {
	const { pathname } = useLocation();
	const list = [...DAILY, ...OFFICE, SETTINGS].find(
		({ to }) => pathname === to || pathname.startsWith(`${to}/`),
	);
	return (
		<ErrorState
			title={message}
			action={
				list && (
					<Link
						to={list.to}
						className={cn(buttonVariants({ variant: "outline" }))}
					>
						Voltar para {list.label}
					</Link>
				)
			}
		/>
	);
}
