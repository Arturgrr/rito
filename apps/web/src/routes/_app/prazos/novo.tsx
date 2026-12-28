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
import {
	DeadlineForm,
	type DeadlinePayload,
} from "./-components/deadline-form.tsx";
import { type DeadlineFields, EMPTY_CALCULATION } from "./-deadline-values.ts";
import { deadlinesKey } from "./-queries.ts";

/** Quem chama de uma publicação ou de um caso manda o que já sabe. */
const search = z.object({
	caso: z.uuid().optional().catch(undefined),
	tribunal: z.string().max(10).optional().catch(undefined),
	disponibilizacao: z.iso.date().optional().catch(undefined),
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
			<BackLink to="/prazos">Todos os prazos</BackLink>
			<PageHeader
				title="Novo prazo"
				description="O prazo criado aqui já entra confirmado."
			/>
			{caso ? <WithCase id={caso} /> : <Form case={null} />}
		</>
	);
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
	const { tribunal, disponibilizacao } = Route.useSearch();
	const navigate = Route.useNavigate();
	const queryClient = useQueryClient();
	const create = useMutation({
		meta: { inlineError: true },
		mutationFn: ({ reason: _reason, ...body }: DeadlinePayload) =>
			unwrap(api.POST("/deadlines/", { body })),
		async onSuccess(deadline) {
			await queryClient.invalidateQueries({ queryKey: deadlinesKey });
			toast.success("Prazo criado.");
			await navigate({
				to: "/prazos",
				search: { id: deadline.id },
				replace: true,
			});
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
			onCancel={() => navigate({ to: "/prazos" })}
			onSubmit={(payload) => create.mutateAsync(payload)}
		/>
	);
}
