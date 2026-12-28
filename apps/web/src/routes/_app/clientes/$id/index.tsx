import { Badge } from "@rito/ui/components/badge";
import { Button, buttonVariants } from "@rito/ui/components/button";
import { Card, CardHeader, CardTitle } from "@rito/ui/components/card";
import { ConfirmAction } from "@rito/ui/components/confirm-action";
import { CopyButton } from "@rito/ui/components/copy-button";
import { PageHeader } from "@rito/ui/components/page-header";
import { toast } from "@rito/ui/components/toast";
import { cn } from "@rito/ui/lib/utils";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { BackLink } from "@/components/back-link.tsx";
import { Fact, Facts } from "@/components/facts.tsx";
import { QueryView } from "@/components/query-view.tsx";
import { api, unwrap } from "@/lib/api.ts";
import { formatDocument } from "@/lib/format.ts";
import { ClientCases } from "../-components/client-cases.tsx";
import { EmailLink, PhoneLink } from "../-components/contact-links.tsx";
import { Contacts } from "../-components/contacts.tsx";
import { type Client, clientQuery, clientsKey } from "../-queries.ts";

export const Route = createFileRoute("/_app/clientes/$id/")({
	head: () => ({ meta: [{ title: "Cliente · Rito" }] }),
	component: ClientPage,
});

function ClientPage() {
	const { id } = Route.useParams();
	const client = useQuery(clientQuery(id));
	return (
		<>
			<BackLink to="/clientes">Clientes</BackLink>
			<QueryView query={client}>
				{(data) => <ClientDetail client={data} />}
			</QueryView>
		</>
	);
}

function ClientDetail({ client }: { client: Client }) {
	const archived = client.archivedAt !== null;
	return (
		<>
			<PageHeader
				title={client.name}
				description={archived && <Badge>Arquivado</Badge>}
				actions={
					<>
						<Link
							to="/clientes/$id/editar"
							params={{ id: client.id }}
							className={cn(buttonVariants({ variant: "outline" }))}
						>
							Editar
						</Link>
						<ArchiveButton client={client} />
					</>
				}
			/>
			<div className="space-y-6">
				<Card>
					<CardHeader>
						<CardTitle>Cadastro</CardTitle>
					</CardHeader>
					<Facts>
						<Fact label="Telefone">
							{client.phone && <PhoneLink phone={client.phone} />}
						</Fact>
						<Fact label="E-mail">
							{client.email && <EmailLink email={client.email} />}
						</Fact>
						<Fact label={client.kind === "person" ? "CPF" : "CNPJ"}>
							{client.document && (
								<span className="flex flex-wrap items-center gap-x-3 gap-y-1 tabular-nums">
									{formatDocument(client.document)}
									<CopyButton
										size="sm"
										variant="ghost"
										text={formatDocument(client.document)}
									/>
								</span>
							)}
						</Fact>
						{client.kind === "person" && (
							<>
								<Fact label="RG">{client.identityCard}</Fact>
								<Fact label="Nacionalidade">{client.nationality}</Fact>
								<Fact label="Estado civil">{client.maritalStatus}</Fact>
								<Fact label="Profissão">{client.occupation}</Fact>
							</>
						)}
						<Fact label="Endereço" className="sm:col-span-2">
							{client.address}
						</Fact>
						{client.notes && (
							<Fact label="Observações" className="col-span-full">
								{client.notes}
							</Fact>
						)}
					</Facts>
				</Card>
				<ClientCases clientId={client.id} canOpenCase={!archived} />
				<Contacts client={client} />
			</div>
		</>
	);
}

function ArchiveButton({ client }: { client: Client }) {
	const queryClient = useQueryClient();
	const archived = client.archivedAt !== null;
	const change = useMutation({
		mutationFn: () => {
			const params = { params: { path: { id: client.id } } };
			return unwrap(
				archived
					? api.POST("/clients/{id}/unarchive", params)
					: api.POST("/clients/{id}/archive", params),
			);
		},
		onSettled: () => queryClient.invalidateQueries({ queryKey: clientsKey }),
		onSuccess: () => {
			toast.success(
				archived ? "Cliente de volta aos ativos." : "Cliente arquivado.",
			);
		},
	});
	if (archived) {
		return (
			<Button
				variant="outline"
				pending={change.isPending}
				onClick={() => change.mutate()}
			>
				Tirar do arquivo
			</Button>
		);
	}
	return (
		<ConfirmAction
			trigger={<Button variant="outline">Arquivar</Button>}
			title={`Arquivar ${client.name}?`}
			description="O cliente sai da lista e não pode ser usado em casos novos. Os casos e documentos dele continuam onde estão, e você pode tirar do arquivo quando quiser."
			confirmLabel="Arquivar cliente"
			onConfirm={() => change.mutateAsync()}
		/>
	);
}
