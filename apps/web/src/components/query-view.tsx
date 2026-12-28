import { Button } from "@rito/ui/components/button";
import { Notice } from "@rito/ui/components/notice";
import { ErrorState, LoadingState } from "@rito/ui/components/states";
import type { UseQueryResult } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { errorMessage } from "@/lib/api.ts";

/**
 * Mostra uma consulta da API em qualquer situação: carregando, falhou, pronta, ou pronta mas
 * desatualizada. Falha nunca vira lista vazia, que a pessoa leria como "nada novo".
 */
export function QueryView<Data>({
	query,
	loading,
	children,
}: {
	query: UseQueryResult<Data>;
	/** Esqueleto da tela, se o "Carregando…" padrão fizer o conteúdo pular. */
	loading?: ReactNode;
	children: (data: Data) => ReactNode;
}) {
	if (query.data === undefined) {
		return query.isError ? (
			<ErrorState
				message={errorMessage(query.error)}
				onRetry={() => void query.refetch()}
			/>
		) : (
			(loading ?? <LoadingState />)
		);
	}
	return (
		<>
			{query.isError && (
				<Notice
					tone="warning"
					title="Estes dados podem estar desatualizados"
					className="mb-4"
				>
					<p>{errorMessage(query.error)}</p>
					<Button
						variant="outline"
						size="sm"
						pending={query.isFetching}
						onClick={() => void query.refetch()}
					>
						Tentar de novo
					</Button>
				</Notice>
			)}
			{children(query.data)}
		</>
	);
}
