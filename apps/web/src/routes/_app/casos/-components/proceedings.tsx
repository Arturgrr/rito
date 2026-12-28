import { Button } from "@rito/ui/components/button";
import { Card, CardHeader, CardTitle } from "@rito/ui/components/card";
import { CopyButton } from "@rito/ui/components/copy-button";
import { useQuery } from "@tanstack/react-query";
import { PlusIcon } from "lucide-react";
import { formatCivilDate, formatCnj, todayInOffice } from "@/lib/format.ts";
import { describeInstant } from "@/lib/relative-date.ts";
import { INSTANCE } from "../-labels.ts";
import { type CaseDetail, datajudQuery, type Proceeding } from "../-queries.ts";
import { SealedBadge } from "./case-badges.tsx";
import { EditProceeding } from "./edit-proceeding.tsx";
import { ProceedingMenu } from "./proceeding-menu.tsx";
import { RegisterProceeding } from "./register-proceeding.tsx";

export function Proceedings({ data }: { data: CaseDetail }) {
	const closed = data.status === "closed";
	return (
		<Card>
			<CardHeader>
				<CardTitle>
					{data.proceedings.length > 1 ? "Processos" : "Processo"}
				</CardTitle>
				{!closed && (
					<RegisterProceeding
						caseId={data.id}
						trigger={
							<Button
								variant={data.proceedings.length === 0 ? "default" : "outline"}
							>
								<PlusIcon aria-hidden />
								Cadastrar processo
							</Button>
						}
					/>
				)}
			</CardHeader>
			{data.proceedings.length === 0 ? (
				<p className="text-muted-foreground">
					{closed
						? "Nenhum processo cadastrado. Para cadastrar, reabra o caso."
						: "Quando houver número, cadastre aqui e o Rito passa a acompanhar sozinho."}
				</p>
			) : (
				<ul className="divide-y">
					{data.proceedings.map((proceeding) => (
						<li key={proceeding.id} className="py-5 first:pt-0 last:pb-0">
							<ProceedingItem proceeding={proceeding} data={data} />
						</li>
					))}
				</ul>
			)}
		</Card>
	);
}

function ProceedingItem({
	proceeding,
	data,
}: {
	proceeding: Proceeding;
	data: CaseDetail;
}) {
	const number = formatCnj(proceeding.cnjNumber);
	const details = [
		proceeding.courtCode,
		proceeding.instance && INSTANCE[proceeding.instance],
		proceeding.proceedingClass,
		proceeding.courtUnit,
	].filter(Boolean);
	return (
		<div className="space-y-3">
			<div className="space-y-1.5">
				<div className="flex flex-wrap items-center gap-x-3 gap-y-2">
					<h3 className="text-lg font-semibold tabular-nums">{number}</h3>
					<CopyButton text={number} size="sm" variant="outline">
						Copiar número
					</CopyButton>
				</div>
				<p>{details.join(", ")}</p>
				{proceeding.sealed && <SealedBadge />}
				{proceeding.monitored ? (
					<LastCheck proceedingId={proceeding.id} />
				) : (
					<p className="text-destructive font-medium">
						Sem acompanhamento: o Rito não busca andamentos deste processo.
					</p>
				)}
			</div>
			<div className="flex flex-wrap gap-2">
				<EditProceeding proceeding={proceeding} />
				<ProceedingMenu proceeding={proceeding} data={data} />
			</div>
		</div>
	);
}

/** O DataJud costuma estar semanas atrás do processo: sem a data dele, "sem novidade" enganaria. */
function LastCheck({ proceedingId }: { proceedingId: string }) {
	const snapshot = useQuery(datajudQuery(proceedingId));
	if (snapshot.isPending) return null;
	return (
		<p className="text-muted-foreground">
			{snapshot.isError
				? "Não foi possível saber quando os andamentos foram conferidos."
				: describeSnapshot(snapshot.data)}
		</p>
	);
}

function describeSnapshot(
	snapshot: {
		found: boolean;
		checkedAt: string;
		sourceUpdatedAt: string | null;
	} | null,
): string {
	if (!snapshot) return "Andamentos ainda não conferidos no DataJud.";
	const checked = `Andamentos conferidos no DataJud ${describeInstant(snapshot.checkedAt)}`;
	if (!snapshot.found) return `${checked}. O processo ainda não aparece lá.`;
	return snapshot.sourceUpdatedAt
		? `${checked}. Os dados de lá são de ${formatCivilDate(todayInOffice(new Date(snapshot.sourceUpdatedAt)))}.`
		: `${checked}.`;
}
