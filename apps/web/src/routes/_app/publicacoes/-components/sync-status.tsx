import { Button, buttonVariants } from "@rito/ui/components/button";
import { Notice } from "@rito/ui/components/notice";
import { cn } from "@rito/ui/lib/utils";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { CircleCheckIcon } from "lucide-react";
import { errorMessage } from "@/lib/api.ts";
import { syncQuery } from "../-queries.ts";
import { type SyncSummary, summarizeSync } from "../-sync.ts";
import { SyncNow } from "./sync-now.tsx";

const linkClass = "text-primary underline underline-offset-4";

/** Endereço público para consultar o DJEN sem o Rito. */
const DJEN_SITE = "https://comunica.pje.jus.br/";

/** Discreto quando está tudo certo, impossível de não ver quando a consulta falhou ou atrasou. */
export function SyncStatus({ details = true }: { details?: boolean }) {
	const sync = useQuery(syncQuery);
	if (sync.data === undefined && !sync.isError) {
		return (
			<p role="status" className="text-muted-foreground">
				Verificando a última consulta ao DJEN…
			</p>
		);
	}
	if (sync.data === undefined || sync.isError) {
		return (
			<Notice tone="danger" title="Não deu para saber se o DJEN foi consultado">
				<p>
					{errorMessage(sync.error)} Pode haver publicação nova que não aparece
					aqui.
				</p>
				<Button
					variant="outline"
					pending={sync.isFetching}
					onClick={() => void sync.refetch()}
				>
					Tentar de novo
				</Button>
			</Notice>
		);
	}
	return <Summary summary={summarizeSync(sync.data)} details={details} />;
}

function Summary({
	summary,
	details,
}: {
	summary: SyncSummary;
	details: boolean;
}) {
	const more = details && (
		<Link to="/publicacoes/consultas" className={linkClass}>
			Ver detalhes das consultas
		</Link>
	);
	if (summary.reliable) {
		return (
			<div className="flex gap-2">
				<CircleCheckIcon
					aria-hidden
					className="text-success mt-0.5 size-5 shrink-0"
				/>
				<p className="flex flex-wrap gap-x-2 gap-y-1">
					{summary.title}. {summary.message}
					{more}
				</p>
			</div>
		);
	}
	return (
		<Notice tone="danger" title={summary.title}>
			<p>{summary.message}</p>
			{summary.detail && <p>{summary.detail}</p>}
			{summary.fix === "register-oab" && (
				<Link
					to="/configuracoes/oabs"
					className={cn(buttonVariants({ variant: "outline" }))}
				>
					Cadastrar a OAB
				</Link>
			)}
			{summary.fix === "sync" && <SyncNow />}
			{summary.fix === "read-details" && details && (
				<Link
					to="/publicacoes/consultas"
					className={cn(buttonVariants({ variant: "outline" }))}
				>
					Conferir
				</Link>
			)}
			<p className="flex flex-wrap gap-x-6 gap-y-2">
				{summary.fix !== "read-details" && more}
				<a
					href={DJEN_SITE}
					target="_blank"
					rel="noreferrer"
					className={linkClass}
				>
					Abrir o site do DJEN
				</a>
			</p>
		</Notice>
	);
}
