import { Button, buttonVariants } from "@rito/ui/components/button";
import {
	Dialog,
	DialogClose,
	DialogContent,
	DialogFooter,
	DialogTrigger,
} from "@rito/ui/components/dialog";
import { Notice } from "@rito/ui/components/notice";
import { toast } from "@rito/ui/components/toast";
import { cn } from "@rito/ui/lib/utils";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { type ReactElement, useState } from "react";
import { z } from "zod";
import { revalidateLogic, useAppForm } from "@/components/form.tsx";
import { MaskedField } from "@/components/masked-field.tsx";
import { ApiError, api, errorMessage, unwrap } from "@/lib/api.ts";
import { maskCnj } from "@/lib/masks.ts";
import { CNJ_MESSAGE, checkCnj } from "../-cnj.ts";
import { casesKey } from "../-queries.ts";

const schema = z.object({
	cnjNumber: z.string().superRefine((value, issues) => {
		const result = checkCnj(value);
		if (result === "ok") return;
		issues.addIssue({
			code: "custom",
			message:
				value.trim() === ""
					? "Digite o número do processo."
					: CNJ_MESSAGE[result],
		});
	}),
	sealed: z.boolean(),
});

export function RegisterProceeding({
	caseId,
	trigger,
}: {
	caseId: string;
	trigger: ReactElement;
}) {
	const [open, setOpen] = useState(false);
	return (
		<Dialog open={open} onOpenChange={setOpen}>
			<DialogTrigger render={trigger} />
			<DialogContent
				title="Cadastrar processo"
				description="O acompanhamento começa sozinho: o Rito busca andamentos e publicações deste processo todos os dias."
			>
				<RegisterForm caseId={caseId} onDone={() => setOpen(false)} />
			</DialogContent>
		</Dialog>
	);
}

const conflictDetails = z.object({ caseId: z.uuid() });

function RegisterForm({
	caseId,
	onDone,
}: {
	caseId: string;
	onDone: () => void;
}) {
	const queryClient = useQueryClient();
	const register = useMutation({
		meta: { inlineError: true },
		mutationFn: (body: z.output<typeof schema>) =>
			unwrap(
				api.POST("/cases/{id}/proceedings", {
					params: { path: { id: caseId } },
					body,
				}),
			),
		async onSuccess(added) {
			await queryClient.invalidateQueries({ queryKey: casesKey });
			toast.success(
				`Processo do ${added.courtCode} cadastrado. O acompanhamento já começou.`,
			);
			onDone();
		},
	});
	const form = useAppForm({
		defaultValues: { cnjNumber: "", sealed: false },
		validationLogic: revalidateLogic(),
		validators: { onDynamic: schema },
		onSubmit: ({ value }) => register.mutateAsync(schema.parse(value)),
	});
	const otherCase =
		register.error instanceof ApiError
			? conflictDetails.safeParse(register.error.details).data?.caseId
			: undefined;

	return (
		<form.AppForm>
			<form.Form>
				<form.AppField
					name="cnjNumber"
					listeners={{ onChange: () => register.reset() }}
				>
					{(field) => {
						const check = checkCnj(field.state.value);
						return (
							<MaskedField
								field={field}
								mask={maskCnj}
								label="Número do processo"
								placeholder="0000000-00.0000.0.00.0000"
								inputMode="numeric"
								className="[&_input]:tabular-nums"
								// Com os 20 dígitos já dá para dizer se está certo, sem esperar o botão.
								error={
									check === "wrong_digit" || check === "too_long"
										? CNJ_MESSAGE[check]
										: undefined
								}
								hint={check === "ok" ? "Número conferido." : "São 20 dígitos."}
							/>
						);
					}}
				</form.AppField>
				<form.AppField name="sealed">
					{(field) => (
						<field.CheckboxField
							label={
								<>
									Corre em segredo de justiça
									<span className="text-muted-foreground block text-sm">
										O caso fica escondido dos agentes de IA até você liberar.
									</span>
								</>
							}
						/>
					)}
				</form.AppField>
				{register.isError && (
					<Notice tone="danger">
						<p>{errorMessage(register.error)}</p>
						{otherCase && otherCase !== caseId && (
							<Link
								to="/casos/$id"
								params={{ id: otherCase }}
								className={cn(
									buttonVariants({ variant: "outline", size: "sm" }),
								)}
							>
								Abrir o outro caso
							</Link>
						)}
					</Notice>
				)}
				<DialogFooter>
					<DialogClose render={<Button variant="outline">Cancelar</Button>} />
					<form.SubmitButton>Cadastrar e acompanhar</form.SubmitButton>
				</DialogFooter>
			</form.Form>
		</form.AppForm>
	);
}
