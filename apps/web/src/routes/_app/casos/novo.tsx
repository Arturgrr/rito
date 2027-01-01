import { Notice } from "@rito/ui/components/notice";
import { PageHeader } from "@rito/ui/components/page-header";
import { useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { BackLink } from "@/components/back-link.tsx";
import { QueryView } from "@/components/query-view.tsx";
import { clientQuery } from "../clientes/-queries.ts";
import { type NoticeDetail, noticeQuery } from "../publicacoes/-queries.ts";
import { CaseForm } from "./-components/case-form.tsx";
import { caseOfProceedingQuery } from "./-queries.ts";

export const Route = createFileRoute("/_app/casos/novo")({
	validateSearch: z.object({
		/** Cliente já escolhido. */
		cliente: z.uuid().optional().catch(undefined),
		/** Publicação que deu origem ao caso. */
		publicacao: z.uuid().optional().catch(undefined),
	}),
	head: () => ({ meta: [{ title: "Novo caso · Rito" }] }),
	component: NewCase,
});

function NewCase() {
	const { cliente, publicacao } = Route.useSearch();
	if (publicacao) {
		return (
			<>
				<BackLink to="/publicacoes" search={{ id: publicacao }}>
					Publicação
				</BackLink>
				<PageHeader title="Novo caso" />
				<CaseOfNotice id={publicacao} />
			</>
		);
	}
	return (
		<>
			{cliente ? (
				<BackToClient id={cliente} />
			) : (
				<BackLink to="/casos">Casos</BackLink>
			)}
			<PageHeader title="Novo caso" />
			{cliente ? <CaseOf clientId={cliente} /> : <CaseForm />}
		</>
	);
}

function BackToClient({ id }: { id: string }) {
	const client = useQuery(clientQuery(id));
	return (
		<BackLink to="/clientes/$id" params={{ id }}>
			{client.data?.name ?? "Cliente"}
		</BackLink>
	);
}

function CaseOf({ clientId }: { clientId: string }) {
	const client = useQuery(clientQuery(clientId));
	return (
		<QueryView query={client}>
			{({ id, name }) => <CaseForm client={{ value: id, label: name }} />}
		</QueryView>
	);
}

function CaseOfNotice({ id }: { id: string }) {
	const notice = useQuery(noticeQuery(id));
	return (
		<QueryView query={notice}>
			{(data) =>
				data.caseId ? (
					<Notice title="Esta publicação já está vinculada a um caso">
						Volte para a publicação para ver o caso ou trocar.
					</Notice>
				) : data.cnjNumber ? (
					<CaseOfProceeding notice={data} cnjNumber={data.cnjNumber} />
				) : (
					<CaseForm notice={data} />
				)
			}
		</QueryView>
	);
}

/** Confere antes de abrir: com o processo já em outro caso, sobraria um caso vazio. */
function CaseOfProceeding({
	notice,
	cnjNumber,
}: {
	notice: NoticeDetail;
	cnjNumber: string;
}) {
	const owner = useQuery(caseOfProceedingQuery(cnjNumber));
	return (
		<QueryView query={owner}>
			{(found) =>
				found ? (
					<Notice title={`O processo já está no caso ${found.title}`}>
						Volte para a publicação e use “Vincular a um caso”.
					</Notice>
				) : (
					<CaseForm notice={notice} />
				)
			}
		</QueryView>
	);
}
