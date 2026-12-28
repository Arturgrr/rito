import { buttonVariants } from "@rito/ui/components/button";
import {
	EmptyState,
	ErrorState,
	LoadingState,
} from "@rito/ui/components/states";
import { useQueryErrorResetBoundary } from "@tanstack/react-query";
import {
	type ErrorComponentProps,
	Link,
	useRouter,
} from "@tanstack/react-router";
import { errorMessage } from "@/lib/api.ts";

export function RoutePending() {
	return <LoadingState className="min-h-80" />;
}

export function RouteError({ error }: ErrorComponentProps) {
	const router = useRouter();
	const { reset } = useQueryErrorResetBoundary();
	return (
		<ErrorState
			className="min-h-80"
			title="Não foi possível abrir esta tela"
			message={errorMessage(error)}
			onRetry={() => {
				reset();
				void router.invalidate();
			}}
		/>
	);
}

export function RouteNotFound() {
	return (
		<EmptyState
			className="min-h-80"
			title="Página não encontrada"
			description="O endereço pode ter mudado ou estar incompleto."
			action={
				<Link to="/hoje" className={buttonVariants()}>
					Ir para Hoje
				</Link>
			}
		/>
	);
}
