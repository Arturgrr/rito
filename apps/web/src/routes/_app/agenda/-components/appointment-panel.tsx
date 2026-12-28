import { Badge } from "@rito/ui/components/badge";
import { Button, buttonVariants } from "@rito/ui/components/button";
import { ConfirmAction } from "@rito/ui/components/confirm-action";
import { Notice } from "@rito/ui/components/notice";
import { Sheet, SheetContent } from "@rito/ui/components/sheet";
import { cn } from "@rito/ui/lib/utils";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { VideoIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Disclosure } from "@/components/disclosure.tsx";
import { Fact, Facts } from "@/components/facts.tsx";
import { NoteDialog } from "@/components/note-dialog.tsx";
import { QueryView } from "@/components/query-view.tsx";
import { api, unwrap } from "@/lib/api.ts";
import { formatInstant } from "@/lib/format.ts";
import { useDecision } from "@/lib/use-decision.ts";
import { valuesOf } from "../-appointment-values.ts";
import { KIND } from "../-labels.ts";
import {
	type AppointmentDetail,
	agendaKey,
	appointmentQuery,
} from "../-queries.ts";
import { describeWhen } from "../-time.ts";
import { AppointmentForm } from "./appointment-form.tsx";
import { AppointmentLink } from "./appointment-link.tsx";
import { StatusBadge } from "./appointment-row.tsx";

/** Detalhe de um compromisso, aberto pelo `id` da URL: os avisos apontam para cá. */
export function AppointmentPanel({
	id,
	onClose,
}: {
	id: string | undefined;
	onClose: () => void;
}) {
	return (
		<Sheet open={id !== undefined} onOpenChange={(open) => open || onClose()}>
			{id !== undefined && <PanelContent key={id} id={id} />}
		</Sheet>
	);
}

function PanelContent({ id }: { id: string }) {
	const appointment = useQuery(appointmentQuery(id));
	const [mode, setMode] = useState<"view" | "edit" | "reschedule">("view");
	const title =
		mode === "edit"
			? "Editar compromisso"
			: mode === "reschedule"
				? "Remarcar compromisso"
				: (appointment.data?.title ?? "Compromisso");
	return (
		<SheetContent title={title}>
			<QueryView query={appointment}>
				{(item) =>
					mode === "view" ? (
						<Details item={item} onChange={setMode} />
					) : (
						<div className="space-y-5">
							{mode === "reschedule" && (
								<p>
									{item.title}, hoje marcado para {describeWhen(item)}.
								</p>
							)}
							<AppointmentForm
								key={mode}
								mode={mode}
								id={item.id}
								initial={valuesOf(item)}
								onDone={() => setMode("view")}
								onCancel={() => setMode("view")}
							/>
						</div>
					)
				}
			</QueryView>
		</SheetContent>
	);
}

function Details({
	item,
	onChange,
}: {
	item: AppointmentDetail;
	onChange: (mode: "edit" | "reschedule") => void;
}) {
	const { details, summary } = useFocusAfterDecision(item.status);
	const nowhere =
		item.kind === "hearing" &&
		!item.location &&
		!item.videoUrl &&
		(item.status === "scheduled" || item.status === "proposed");
	return (
		<div ref={details} className="space-y-5">
			<div className="space-y-2">
				<div className="flex flex-wrap gap-2">
					<Badge>{KIND[item.kind]}</Badge>
					<StatusBadge item={item} />
				</div>
				<p
					ref={summary}
					tabIndex={-1}
					className="text-lg font-semibold outline-none first-letter:uppercase"
				>
					{describeWhen(item)}
				</p>
			</div>
			{item.status === "proposed" && (
				<Notice
					tone="warning"
					title={
						item.proposedByAgent
							? "Proposta feita pela IA"
							: "Proposta sem confirmar"
					}
				>
					Confira o dia, a hora e o local na publicação. Só entra na agenda se
					você confirmar.
				</Notice>
			)}
			{item.conflicts.length > 0 && (
				<Notice tone="warning" title="Já há compromisso neste horário">
					<ul className="space-y-1">
						{item.conflicts.map((other) => (
							<li key={other.id}>
								<AppointmentLink
									id={other.id}
									className="text-primary underline underline-offset-4 hover:no-underline"
								>
									{other.title}
								</AppointmentLink>
								{", "}
								{other.allDay
									? "dia inteiro"
									: `${formatInstant(other.startsAt)}`}
								{other.status === "proposed" && " (falta confirmar)"}
							</li>
						))}
					</ul>
				</Notice>
			)}
			{nowhere && (
				<Notice tone="warning">Falta o local ou o link desta audiência.</Notice>
			)}
			{item.videoUrl && (
				<div className="space-y-1.5">
					<a
						href={item.videoUrl}
						target="_blank"
						rel="noopener noreferrer"
						className={cn(buttonVariants({ variant: "outline" }))}
					>
						<VideoIcon aria-hidden />
						Abrir videochamada
					</a>
					{/* O link pode ter vindo da IA: a pessoa precisa ver para onde vai. */}
					<p className="text-muted-foreground text-sm wrap-anywhere">
						{item.videoUrl}
					</p>
				</div>
			)}
			{(item.location || item.caseId || item.notes) && (
				<Facts className="sm:grid-cols-1 lg:grid-cols-1">
					{item.location && <Fact label="Local">{item.location}</Fact>}
					{item.caseId && (
						<Fact label="Caso">
							<Link
								to="/casos/$id"
								params={{ id: item.caseId }}
								search={{ compromisso: item.id }}
								className="text-primary underline underline-offset-4 hover:no-underline"
							>
								{item.caseTitle ?? "Abrir o caso"}
							</Link>
						</Fact>
					)}
					{item.notes && <Fact label="Observações">{item.notes}</Fact>}
				</Facts>
			)}
			<Actions item={item} onChange={onChange} />
			{item.history.length > 0 && <History item={item} />}
		</div>
	);
}

/** Decidido, o botão em que a pessoa estava some. O foco vai para o resumo em vez de se perder na janela. */
function useFocusAfterDecision(status: AppointmentDetail["status"]) {
	const details = useRef<HTMLDivElement>(null);
	const summary = useRef<HTMLParagraphElement>(null);
	const shown = useRef(status);
	useEffect(() => {
		if (shown.current === status) return;
		shown.current = status;
		// A pergunta ainda está fechando, e o tempo disso varia. Enquanto ela está na tela, o foco é dela.
		const watch = setInterval(() => {
			if (document.querySelector("[role=alertdialog]")) return;
			// Sem o botão de origem, a janela põe o foco em "Fechar": um Enter a mais fecharia o painel.
			if (!details.current?.contains(document.activeElement)) {
				summary.current?.focus();
			}
		}, 50);
		const stop = setTimeout(() => clearInterval(watch), 1000);
		return () => {
			clearInterval(watch);
			clearTimeout(stop);
		};
	}, [status]);
	return { details, summary };
}

function Actions({
	item,
	onChange,
}: {
	item: AppointmentDetail;
	onChange: (mode: "edit" | "reschedule") => void;
}) {
	const decide = useDecision(agendaKey);
	const params = { path: { id: item.id } };
	const edit = (
		<Button variant="outline" onClick={() => onChange("edit")}>
			Editar dados
		</Button>
	);
	const reschedule = (
		<Button variant="outline" onClick={() => onChange("reschedule")}>
			{item.status === "proposed" ? "Mudar dia ou hora" : "Remarcar"}
		</Button>
	);
	if (item.status === "cancelled") return null;
	if (item.status === "done") {
		return <div className="flex flex-wrap gap-3">{edit}</div>;
	}
	if (item.status === "proposed") {
		return (
			<div className="flex flex-wrap gap-3">
				<ConfirmAction
					trigger={<Button>Confirmar</Button>}
					title="Pôr na agenda?"
					description={
						<span className="block">
							{item.title}, {describeWhen(item)}.
						</span>
					}
					confirmLabel="Confirmar compromisso"
					onConfirm={() =>
						decide(
							() =>
								unwrap(
									api.POST("/agenda/appointments/{id}/confirm", { params }),
								),
							"Compromisso confirmado.",
						)
					}
				/>
				{reschedule}
				{edit}
				<ConfirmAction
					trigger={<Button variant="outline">Descartar</Button>}
					title="Descartar esta proposta?"
					description="Ela não entra na agenda e não pode ser recuperada."
					confirmLabel="Descartar proposta"
					destructive
					onConfirm={() =>
						decide(
							() =>
								unwrap(
									api.POST("/agenda/appointments/{id}/discard", {
										params,
										body: { reason: null },
									}),
								),
							"Proposta descartada.",
						)
					}
				/>
			</div>
		);
	}
	const started = Date.parse(item.startsAt) <= Date.now();
	return (
		<div className="flex flex-wrap gap-3">
			{started && (
				<ConfirmAction
					trigger={<Button>Marcar como realizado</Button>}
					title="Marcar como realizado?"
					description="Depois disso não dá para remarcar nem cancelar."
					confirmLabel="Marcar como realizado"
					onConfirm={() =>
						decide(
							() =>
								unwrap(
									api.POST("/agenda/appointments/{id}/complete", { params }),
								),
							"Compromisso realizado.",
						)
					}
				/>
			)}
			{reschedule}
			{edit}
			<NoteDialog
				trigger={<Button variant="outline">Cancelar compromisso</Button>}
				title="Cancelar este compromisso?"
				description="Ele sai da agenda e o Rito para de lembrar dele. Se só mudou o dia, use “Remarcar”."
				noteLabel="Motivo"
				maxLength={500}
				confirmLabel="Cancelar compromisso"
				destructive
				onConfirm={(reason) =>
					decide(
						() =>
							unwrap(
								api.POST("/agenda/appointments/{id}/cancel", {
									params,
									body: { reason },
								}),
							),
						"Compromisso cancelado.",
					)
				}
			/>
		</div>
	);
}

const HISTORY: Record<AppointmentDetail["history"][number]["action"], string> =
	{
		confirmed: "Proposta confirmada",
		discarded: "Proposta descartada",
		rescheduled: "Remarcado",
		edited: "Dados alterados",
		cancelled: "Cancelado",
		done: "Marcado como realizado",
	};

function History({ item }: { item: AppointmentDetail }) {
	return (
		<Disclosure title="Histórico de mudanças">
			<ul className="space-y-2">
				{item.history.map((change) => (
					<li key={`${change.at} ${change.action}`}>
						{HISTORY[change.action]} em {formatInstant(change.at)}.
						{change.previousStartsAt &&
							` Antes era ${formatInstant(change.previousStartsAt)}.`}
						{change.reason && ` Motivo: ${change.reason}`}
					</li>
				))}
			</ul>
		</Disclosure>
	);
}
