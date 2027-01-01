import { PageHeader } from "@rito/ui/components/page-header";
import { toast } from "@rito/ui/components/toast";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { BackLink } from "@/components/back-link.tsx";
import { QueryView } from "@/components/query-view.tsx";
import { api, unwrap } from "@/lib/api.ts";
import { caseSummaryQuery } from "@/lib/case-client.ts";
import { courtOption } from "@/lib/courts.ts";
import { DeadlineForm } from "./-components/deadline-form.tsx";
import {
	type DeadlineFields,
	type DeadlinePayload,
	EMPTY_CALCULATION,
} from "./-deadline-values.ts";
import { deadlinesKey } from "./-queries.ts";

/** Quem chama de uma publicação ou de um caso manda o que já sabe. */
const search = z.object({
	caso: z.uuid().optional().catch(undefined),
	tribunal: z.string().max(10).optional().catch(undefined),
	disponibilizacao: z.iso.date().optional().catch(undefined),
	/** Publicação de onde a pessoa veio: "voltar" e "cancelar" levam para ela. */
	publicacao: z.uuid().optional().catch(undefined),
});

export const Route = createFileRoute("/_app/prazos/novo")({
	validateSearch: search,
	head: () => ({ meta: [{ title: "Novo prazo · Rito" }] }),
	component: NewDeadline,
});

function NewDeadline() {
	const { caso } = Route.useSearch();
	return (
		<>
			<Back />
			<PageHeader
				title="Novo prazo"
				description="O prazo criado aqui já entra confirmado."
			/>
			{caso ? <WithCase id={caso} /> : <Form case={null} />}
		</>
	);
}

function Back() {
	const { caso, publicacao } = Route.useSearch();
	if (publicacao) {
		return (
			<BackLink to="/publicacoes" search={{ id: publicacao }}>
				Publicação
			</BackLink>
		);
	}
	if (caso) {
		return (
			<BackLink to="/casos/$id" params={{ id: caso }}>
				Caso
			</BackLink>
		);
	}
	return <BackLink to="/prazos">Todos os prazos</BackLink>;
}

/** Espera o nome do caso, para a pessoa ver em qual está criando. */
function WithCase({ id }: { id: string }) {
	const found = useQuery(caseSummaryQuery(id));
	return (
		<QueryView query={found}>
			{(data) => <Form case={{ value: data.id, label: data.title }} />}
		</QueryView>
	);
}

function Form({ case: initialCase }: Pick<DeadlineFields, "case">) {
	const { tribunal, disponibilizacao, caso, publicacao } = Route.useSearch();
	const navigate = Route.useNavigate();
	const queryClient = useQueryClient();
	const create = useMutation({
		mutationFn: ({
			reason: _reason,
			countingConfirmed: _confirmed,
			...body
		}: DeadlinePayload) =>
			unwrap(
				api.POST("/deadlines/", {
					body: { ...body, noticeId: publicacao ?? null },
				}),
			),
		async onSuccess(deadline) {
			await queryClient.invalidateQueries({ queryKey: deadlinesKey });
			toast.success("Prazo criado.");
			// Vinda de uma publicação, a pessoa ainda precisa decidir sobre ela.
			await navigate(
				publicacao
					? { to: "/publicacoes", search: { id: publicacao }, replace: true }
					: { to: "/prazos", search: { id: deadline.id }, replace: true },
			);
		},
	});
	return (
		<DeadlineForm
			initial={{
				...EMPTY_CALCULATION,
				court: tribunal ? courtOption(tribunal) : null,
				baseOn: disponibilizacao ?? "",
				title: "",
				case: initialCase,
				mode: "calculate",
				otherDate: false,
				dueOn: "",
				notes: "",
				reason: "",
			}}
			onCancel={() =>
				publicacao
					? navigate({ to: "/publicacoes", search: { id: publicacao } })
					: caso
						? navigate({ to: "/casos/$id", params: { id: caso } })
						: navigate({ to: "/prazos" })
			}
			onSubmit={(payload) => create.mutateAsync(payload)}
		/>
	);
}
