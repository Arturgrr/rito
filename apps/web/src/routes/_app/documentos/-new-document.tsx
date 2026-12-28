import { Button } from "@rito/ui/components/button";
import type { ComboboxOption } from "@rito/ui/components/combobox";
import {
	Dialog,
	DialogContent,
	DialogTrigger,
} from "@rito/ui/components/dialog";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { PlusIcon } from "lucide-react";
import { useState } from "react";
import { api, unwrap } from "@/lib/api.ts";
import { DetailsForm, type DetailsInput } from "./-details-form.tsx";

/** Botão e janela de documento novo. Depois de criado, abre o documento. */
export function NewDocument({
	about,
}: {
	/** Caso já escolhido, quando a tela é de um. */
	about?: ComboboxOption | undefined;
}) {
	const [open, setOpen] = useState(false);
	return (
		<Dialog open={open} onOpenChange={setOpen}>
			<DialogTrigger
				render={
					<Button>
						<PlusIcon aria-hidden />
						Novo documento
					</Button>
				}
			/>
			<DialogContent title="Novo documento">
				<NewDocumentForm about={about ?? null} />
			</DialogContent>
		</Dialog>
	);
}

function NewDocumentForm({ about }: { about: ComboboxOption | null }) {
	const navigate = useNavigate();
	const queryClient = useQueryClient();
	const create = useMutation({
		meta: { inlineError: true },
		mutationFn: ({
			details,
			templateId,
		}: {
			details: DetailsInput;
			templateId: string | null;
		}) =>
			unwrap(
				api.POST("/documents/", {
					body: { ...details, ...(templateId ? { templateId } : {}) },
				}),
			),
		async onSuccess({ id }, { templateId }) {
			// Também a lista de documentos do caso, que é outra consulta.
			void queryClient.invalidateQueries({ queryKey: ["documents"] });
			// Do modelo, primeiro se vê o que faltou preencher; em branco, só resta escrever.
			await navigate({
				to: "/documentos/$id",
				params: { id },
				search: templateId ? {} : { modo: "editar" },
			});
		},
	});
	return (
		<DetailsForm
			withTemplate
			initial={{
				title: "",
				kind: null,
				case: about,
				client: null,
				proceedingId: null,
				oabRegistrationId: null,
			}}
			submitLabel="Criar"
			error={create.error}
			onSubmit={(details, templateId) =>
				create.mutateAsync({ details, templateId })
			}
		/>
	);
}
