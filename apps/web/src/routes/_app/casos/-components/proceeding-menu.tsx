import {
	AlertDialog,
	AlertDialogContent,
} from "@rito/ui/components/alert-dialog";
import { Button } from "@rito/ui/components/button";
import {
	Dialog,
	DialogContent,
	DialogFooter,
} from "@rito/ui/components/dialog";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuTrigger,
} from "@rito/ui/components/dropdown-menu";
import { Notice } from "@rito/ui/components/notice";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { type ReactNode, useState } from "react";
import { z } from "zod";
import { revalidateLogic, useAppForm } from "@/components/form.tsx";
import { api, errorMessage, unwrap } from "@/lib/api.ts";
import { useCaseOptions } from "@/lib/case-client.ts";
import { formatCnj } from "@/lib/format.ts";
import { useDecision } from "@/lib/use-decision.ts";
import { type CaseDetail, casesKey, type Proceeding } from "../-queries.ts";

type Action = "stop" | "resume" | "move" | "remove";

/** Ações raras, longe do uso de todo dia. Cada uma explica o efeito antes de acontecer. */
export function ProceedingMenu({
	proceeding,
	data,
}: {
	proceeding: Proceeding;
	data: CaseDetail;
}) {
	const [action, setAction] = useState<Action | null>(null);
	const decide = useDecision(casesKey);
	const queryClient = useQueryClient();
	const close = () => setAction(null);
	const path = { id: proceeding.id };
	const number = formatCnj(proceeding.cnjNumber);
	const { monitored } = proceeding;
	const setMonitored = (next: boolean) =>
		decide(
			() =>
				unwrap(
					api.PATCH("/cases/proceedings/{id}", {
						params: { path },
						body: { monitored: next },
					}),
				),
			next ? "Acompanhamento ligado de novo." : "Acompanhamento desligado.",
		);

	return (
		<>
			<DropdownMenu>
				<DropdownMenuTrigger
					render={
						<Button
							variant="outline"
							size="sm"
							aria-label={`Mais opções do processo ${number}`}
						>
							Mais opções
						</Button>
					}
				/>
				<DropdownMenuContent align="start">
					<DropdownMenuItem
						onClick={() => setAction(monitored ? "stop" : "resume")}
					>
						{monitored ? "Parar de acompanhar" : "Voltar a acompanhar"}
					</DropdownMenuItem>
					<DropdownMenuItem onClick={() => setAction("move")}>
						Mover para outro caso
					</DropdownMenuItem>
					<DropdownMenuItem destructive onClick={() => setAction("remove")}>
						Remover, foi cadastrado errado
					</DropdownMenuItem>
				</DropdownMenuContent>
			</DropdownMenu>
			<Confirm
				open={action === "stop"}
				onClose={close}
				title="Parar de acompanhar este processo?"
				description="O Rito deixa de buscar os andamentos dele. Publicações continuam chegando só pela sua OAB. Um prazo pode passar sem aviso."
				confirmLabel="Parar de acompanhar"
				destructive
				onConfirm={() => setMonitored(false)}
			/>
			<Confirm
				open={action === "resume"}
				onClose={close}
				title="Voltar a acompanhar este processo?"
				description="O Rito volta a buscar andamentos e publicações todos os dias."
				confirmLabel="Voltar a acompanhar"
				onConfirm={() => setMonitored(true)}
			/>
			<Confirm
				open={action === "remove"}
				onClose={close}
				title={`Remover o processo ${number}?`}
				description="Use só se o número foi cadastrado por engano. O Rito para de acompanhar este processo. Se já houver andamentos, ele não pode ser removido."
				confirmLabel="Remover processo"
				destructive
				onConfirm={() =>
					decide(
						() =>
							unwrap(
								api.DELETE("/cases/proceedings/{id}", { params: { path } }),
							),
						"Processo removido.",
					)
				}
			/>
			<Dialog open={action === "move"} onOpenChange={(open) => open || close()}>
				<DialogContent
					title="Mover para outro caso"
					description={`Os andamentos do processo ${number} vão junto. As anotações ficam neste caso.`}
				>
					<MoveForm
						currentCaseId={data.id}
						onClose={close}
						onMove={async (target) => {
							await decide(
								() =>
									unwrap(
										api.POST("/cases/proceedings/{id}/move", {
											params: { path },
											body: { caseId: target.value },
										}),
									),
								`Processo movido para “${target.label}”.`,
							);
							void queryClient.invalidateQueries({ queryKey: ["courts"] });
						}}
					/>
				</DialogContent>
			</Dialog>
		</>
	);
}

/** Como `ConfirmAction`, mas aberta por um item de menu, que some ao ser clicado. */
function Confirm({
	open,
	onClose,
	title,
	description,
	confirmLabel,
	destructive = false,
	onConfirm,
}: {
	open: boolean;
	onClose: () => void;
	title: string;
	description: ReactNode;
	confirmLabel: string;
	destructive?: boolean;
	onConfirm: () => Promise<unknown>;
}) {
	const run = useMutation({
		meta: { inlineError: true },
		mutationFn: onConfirm,
		onSuccess: onClose,
	});
	return (
		<AlertDialog
			open={open}
			onOpenChange={(next) => next || run.isPending || onClose()}
		>
			<AlertDialogContent title={title} description={description}>
				{run.isError && (
					<Notice tone="danger">{errorMessage(run.error)}</Notice>
				)}
				<DialogFooter>
					<Button variant="outline" disabled={run.isPending} onClick={onClose}>
						Cancelar
					</Button>
					<Button
						variant={destructive ? "destructive" : "default"}
						pending={run.isPending}
						onClick={() => run.mutate()}
					>
						{confirmLabel}
					</Button>
				</DialogFooter>
			</AlertDialogContent>
		</AlertDialog>
	);
}

const caseOption = z.object({ value: z.string(), label: z.string() });
const moveSchema = z.object({
	target: caseOption
		.nullable()
		.refine((value) => value !== null, "Escolha o caso certo."),
});

function MoveForm({
	currentCaseId,
	onClose,
	onMove,
}: {
	currentCaseId: string;
	onClose: () => void;
	onMove: (target: z.output<typeof caseOption>) => Promise<void>;
}) {
	const cases = useCaseOptions();
	const move = useMutation({
		meta: { inlineError: true },
		mutationFn: onMove,
		onSuccess: onClose,
	});
	const defaultValues: z.input<typeof moveSchema> = { target: null };
	const form = useAppForm({
		defaultValues,
		validationLogic: revalidateLogic(),
		validators: { onDynamic: moveSchema },
		async onSubmit({ value }) {
			if (value.target) await move.mutateAsync(value.target);
		},
	});
	return (
		<form.AppForm>
			<form.Form>
				{move.isError && (
					<Notice tone="danger">{errorMessage(move.error)}</Notice>
				)}
				<form.AppField name="target">
					{(field) => (
						<field.ComboboxField
							label="Caso certo"
							{...cases}
							options={cases.options.filter(
								({ value }) => value !== currentCaseId,
							)}
						/>
					)}
				</form.AppField>
				<DialogFooter>
					<Button variant="outline" onClick={onClose}>
						Cancelar
					</Button>
					<form.SubmitButton>Mover processo</form.SubmitButton>
				</DialogFooter>
			</form.Form>
		</form.AppForm>
	);
}
