import { Card, CardHeader, CardTitle } from "@rito/ui/components/card";
import { Pagination } from "@rito/ui/components/pagination";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { QueryView } from "@/components/query-view.tsx";
import { describeInstant } from "@/lib/relative-date.ts";
import { failedDeliveriesQuery } from "../-notification-queries.ts";

export function FailedDeliveries() {
	const [page, setPage] = useState(1);
	const failed = useQuery(failedDeliveriesQuery(page));
	return (
		<Card>
			<CardHeader>
				<CardTitle description="Falhas ao enviar por e-mail ou para a tela do aparelho.">
					Avisos que não chegaram
				</CardTitle>
			</CardHeader>
			<QueryView query={failed} onPageChange={setPage}>
				{(data) =>
					data.items.length === 0 ? (
						<p>Nenhuma falha de envio.</p>
					) : (
						<div>
							<ul className="-my-3.5 divide-y">
								{data.items.map((item) => (
									<li key={item.id} className="py-3.5">
										<p className="font-medium wrap-anywhere">{item.title}</p>
										<p className="text-muted-foreground">
											{item.channel === "email" ? "E-mail" : "Tela do aparelho"}
											, {describeInstant(item.createdAt)}
										</p>
										{item.lastError && (
											<p className="wrap-anywhere">{item.lastError}</p>
										)}
										<p
											className={
												item.willRetry ? undefined : "text-destructive"
											}
										>
											{item.willRetry
												? "O Rito vai tentar de novo."
												: "O Rito desistiu depois de várias tentativas."}
										</p>
									</li>
								))}
							</ul>
							<div className="mt-7 empty:hidden">
								<Pagination {...data} onPageChange={setPage} />
							</div>
						</div>
					)
				}
			</QueryView>
		</Card>
	);
}
