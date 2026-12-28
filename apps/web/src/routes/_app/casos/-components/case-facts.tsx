import { Card, CardHeader, CardTitle } from "@rito/ui/components/card";
import { Link } from "@tanstack/react-router";
import { Fact, Facts } from "@/components/facts.tsx";
import { formatInstant } from "@/lib/format.ts";
import type { CaseDetail } from "../-queries.ts";

export function CaseFacts({ data }: { data: CaseDetail }) {
	return (
		<Card>
			<CardHeader>
				<CardTitle>Dados do caso</CardTitle>
			</CardHeader>
			<Facts>
				<Fact label={data.clients.length > 1 ? "Clientes" : "Cliente"}>
					{data.clients.length === 0 ? null : (
						<ul>
							{data.clients.map((client) => (
								<li key={client.id}>
									<Link
										to="/clientes/$id"
										params={{ id: client.id }}
										className="text-primary underline underline-offset-4 hover:no-underline"
									>
										{client.name ?? "Nome indisponível agora"}
									</Link>
								</li>
							))}
						</ul>
					)}
				</Fact>
				<Fact label="Parte contrária">{data.opposingParty}</Fact>
				<Fact label={data.closedAt ? "Encerrado em" : "Aberto em"}>
					{formatInstant(data.closedAt ?? data.createdAt)}
				</Fact>
				<Fact label="Resumo" className="col-span-full max-w-prose">
					{data.description}
				</Fact>
			</Facts>
		</Card>
	);
}
