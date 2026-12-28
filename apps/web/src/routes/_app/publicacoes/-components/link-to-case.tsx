import { Button } from "@rito/ui/components/button";
import { Combobox, type ComboboxOption } from "@rito/ui/components/combobox";
import { ConfirmAction } from "@rito/ui/components/confirm-action";
import {
	Dialog,
	DialogClose,
	DialogContent,
	DialogFooter,
	DialogTrigger,
} from "@rito/ui/components/dialog";
import { useUnsavedChanges } from "@rito/ui/components/discard-guard";
import { Field } from "@rito/ui/components/field";
import { toast } from "@rito/ui/components/toast";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { api, unwrap } from "@/lib/api.ts";
import { caseSummaryQuery, useCaseOptions } from "@/lib/case-client.ts";
import { type NoticeDetail, noticesKey } from "../-queries.ts";

export function LinkToCase({ notice }: { notice: NoticeDetail }) {
	const [open, setOpen] = useState(false);
	const queryClient = useQueryClient();
	const link = useMutation({
		async mutationFn(caseId: string | null) {
			// Se o processo da publicação está neste caso, o vínculo vai até ele.
			const found = caseId
				? await queryClient.fetchQuery(caseSummaryQuery(caseId))
				: null;
			const proceeding = found?.proceedings.find(
				({ cnjNumber }) => cnjNumber === notice.cnjNumber,
			);
			await unwrap(
				api.PUT("/courts/notices/{id}/link", {
					params: { path: { id: notice.id } },
					body: { caseId, proceedingId: proceeding?.id ?? null },
				}),
			);
		},
		async onSuccess(_result, caseId) {
			await queryClient.invalidateQueries({ queryKey: noticesKey });
			toast.success(
				caseId ? "Publicação vinculada ao caso." : "Publicação desvinculada.",
			);
		},
	});
	return (
		<div className="mt-1 flex flex-wrap gap-2">
			<Dialog open={open} onOpenChange={setOpen}>
				<DialogTrigger
					render={
						<Button variant="outline" size="sm">
							{notice.caseId ? "Trocar o caso" : "Vincular a um caso"}
						</Button>
					}
				/>
				<DialogContent title="Vincular a um caso">
					<PickCase
						pending={link.isPending}
						onPick={async (caseId) => {
							await link.mutateAsync(caseId);
							setOpen(false);
						}}
					/>
				</DialogContent>
			</Dialog>
			{notice.caseId && (
				<ConfirmAction
					trigger={
						<Button variant="ghost" size="sm">
							Desvincular
						</Button>
					}
					title="Desvincular do caso?"
					description="A publicação continua no Rito, sem caso."
					confirmLabel="Desvincular"
					onConfirm={() => link.mutateAsync(null)}
				/>
			)}
		</div>
	);
}

function PickCase({
	pending,
	onPick,
}: {
	pending: boolean;
	onPick: (caseId: string) => Promise<void>;
}) {
	const cases = useCaseOptions();
	const [chosen, setChosen] = useState<ComboboxOption | null>(null);
	useUnsavedChanges(() => chosen !== null && !pending);
	return (
		<>
			<Field label="Caso">
				<Combobox
					{...cases}
					value={chosen}
					onValueChange={setChosen}
					placeholder="Nome do caso, cliente ou processo"
				/>
			</Field>
			<DialogFooter>
				<DialogClose render={<Button variant="outline">Cancelar</Button>} />
				<Button
					disabled={!chosen}
					pending={pending}
					onClick={() => {
						// O erro já vira aviso pela mutação, e a janela continua aberta.
						if (chosen) onPick(chosen.value).catch(() => {});
					}}
				>
					Vincular
				</Button>
			</DialogFooter>
		</>
	);
}
