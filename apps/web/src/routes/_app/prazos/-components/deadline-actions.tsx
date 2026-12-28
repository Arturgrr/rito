import { Button } from "@rito/ui/components/button";
import { DateField } from "@rito/ui/components/date-field";
import {
	Dialog,
	DialogClose,
	DialogContent,
	DialogFooter,
	DialogTrigger,
} from "@rito/ui/components/dialog";
import { useUnsavedChanges } from "@rito/ui/components/discard-guard";
import { Field } from "@rito/ui/components/field";
import { Notice } from "@rito/ui/components/notice";
import { isCivilDate } from "@rito/ui/lib/civil-date";
import { type ReactNode, useState } from "react";
import { NoteDialog } from "@/components/note-dialog.tsx";
import { api, unwrap } from "@/lib/api.ts";
import { formatCivilDate, todayInOffice } from "@/lib/format.ts";
import { describeDue, formatDayWithWeekday } from "@/lib/relative-date.ts";
import { useDecision } from "@/lib/use-decision.ts";
import { type Deadline, deadlinesKey } from "../-queries.ts";
import { OtherDate } from "./other-date.tsx";

/**
 * Decisões sobre um prazo. `version` é a que a pessoa viu na tela; `onChanged` recebe a nova, para quem
 * trava a versão lida não confundir a ação dela com uma mudança de fora.
 */
export function DeadlineActions({
	deadline,
	version,
	onChanged,
	children,
}: {
	deadline: Deadline;
	version: number;
	onChanged: (version: number) => void;
	/** Outras ações, entre a principal e a de dispensar. */
	children?: ReactNode;
}) {
	const decide = useDecision(deadlinesKey);
	const path = { id: deadline.id };
	const run = (work: () => Promise<Deadline>, success: string) =>
		decide(async () => onChanged((await work()).version), success);
	const pending = deadline.status === "proposed" || deadline.status === "open";

	return (
		<div className="flex flex-wrap gap-3">
			{deadline.status === "proposed" && (
				<ConfirmDeadline
					deadline={deadline}
					onConfirm={(dueOn) =>
						run(
							() =>
								unwrap(
									api.POST("/deadlines/{id}/confirm", {
										params: { path },
										body: { version, dueOn },
									}),
								),
							`Prazo confirmado para ${formatCivilDate(dueOn)}.`,
						)
					}
				/>
			)}
			{deadline.status === "open" && (
				<NoteDialog
					trigger={<Button>Marcar como cumprido</Button>}
					title="Marcar como cumprido?"
					description={`${deadline.title}, com vencimento em ${formatCivilDate(deadline.dueOn)}. O Rito para de avisar sobre este prazo.`}
					noteLabel="Anotação"
					noteHint="Por exemplo, o número do protocolo."
					confirmLabel="Marcar como cumprido"
					onConfirm={(note) =>
						run(
							() =>
								unwrap(
									api.POST("/deadlines/{id}/complete", {
										params: { path },
										body: { version, ...(note && { note }) },
									}),
								),
							"Prazo marcado como cumprido.",
						)
					}
				/>
			)}
			{children}
			{pending ? (
				<NoteDialog
					trigger={<Button variant="outline">Dispensar</Button>}
					title="Dispensar este prazo?"
					description={`${deadline.title}, com vencimento em ${formatCivilDate(deadline.dueOn)}. O Rito para de avisar sobre ele.`}
					noteLabel="Por que não precisa ser cumprido"
					requiredMessage="Escreva o motivo, para lembrar depois."
					confirmLabel="Dispensar prazo"
					destructive
					onConfirm={(reason) =>
						run(
							() =>
								unwrap(
									api.POST("/deadlines/{id}/dismiss", {
										params: { path },
										body: { version, reason: reason ?? "" },
									}),
								),
							"Prazo dispensado.",
						)
					}
				/>
			) : (
				<NoteDialog
					trigger={<Button variant="outline">Reabrir prazo</Button>}
					title="Reabrir este prazo?"
					description="Ele volta para a lista e o Rito volta a avisar."
					noteLabel="Motivo"
					confirmLabel="Reabrir prazo"
					onConfirm={(reason) =>
						run(
							() =>
								unwrap(
									api.POST("/deadlines/{id}/reopen", {
										params: { path },
										body: { version, ...(reason && { reason }) },
									}),
								),
							"Prazo reaberto.",
						)
					}
				/>
			)}
		</div>
	);
}

function ConfirmDeadline({
	deadline,
	onConfirm,
}: {
	deadline: Deadline;
	onConfirm: (dueOn: string) => Promise<unknown>;
}) {
	const [open, setOpen] = useState(false);
	return (
		<Dialog open={open} onOpenChange={setOpen}>
			<DialogTrigger render={<Button>Confirmar prazo</Button>} />
			<DialogContent title="Confirmar este prazo?" description={deadline.title}>
				<ConfirmForm
					deadline={deadline}
					onConfirm={onConfirm}
					onDone={() => setOpen(false)}
				/>
			</DialogContent>
		</Dialog>
	);
}

function ConfirmForm({
	deadline,
	onConfirm,
	onDone,
}: {
	deadline: Deadline;
	onConfirm: (dueOn: string) => Promise<unknown>;
	onDone: () => void;
}) {
	const [dueOn, setDueOn] = useState(deadline.dueOn);
	const [changing, setChanging] = useState(false);
	const [pending, setPending] = useState(false);
	const valid = isCivilDate(dueOn);
	const today = todayInOffice();
	useUnsavedChanges(() => dueOn !== deadline.dueOn && !pending);

	async function submit() {
		setPending(true);
		try {
			await onConfirm(dueOn);
			onDone();
		} catch {
			// Já avisado por `useDecision`. A janela aberta permite tentar de novo.
		} finally {
			setPending(false);
		}
	}

	return (
		<>
			{valid && (
				<div>
					<p className="text-xl font-semibold tabular-nums">
						{formatDayWithWeekday(dueOn)}
					</p>
					<p className="text-muted-foreground">{describeDue(dueOn, today)}</p>
				</div>
			)}
			<OtherDate {...deadline} />
			{changing ? (
				<Field label="Vencimento">
					<DateField value={dueOn} onValueChange={setDueOn} />
				</Field>
			) : (
				<Button
					variant="link"
					size="inline"
					className="self-start"
					onClick={() => setChanging(true)}
				>
					O vencimento é outro
				</Button>
			)}
			{valid && dueOn > deadline.dueOn && (
				<Notice tone="danger" title="Esta data é depois da sugerida">
					<p>
						A sugestão é {formatCivilDate(deadline.dueOn)}. Confirme a data mais
						tarde só se tiver certeza.
					</p>
				</Notice>
			)}
			{valid && dueOn < today && (
				<Notice tone="warning">Esta data já passou.</Notice>
			)}
			<DialogFooter>
				<DialogClose
					disabled={pending}
					render={<Button variant="outline">Cancelar</Button>}
				/>
				<Button disabled={!valid} pending={pending} onClick={submit}>
					{valid ? `Confirmar para ${formatCivilDate(dueOn)}` : "Confirmar"}
				</Button>
			</DialogFooter>
		</>
	);
}
