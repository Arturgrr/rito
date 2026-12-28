import { Button } from "@rito/ui/components/button";
import { ConfirmAction } from "@rito/ui/components/confirm-action";
import { Field } from "@rito/ui/components/field";
import { Input } from "@rito/ui/components/input";
import { Notice } from "@rito/ui/components/notice";
import { Select } from "@rito/ui/components/select";
import { toast } from "@rito/ui/components/toast";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { SessionExpired } from "@/components/session-expired.tsx";
import { api, errorMessage, unwrap } from "@/lib/api.ts";
import { formatInstant } from "@/lib/format.ts";
import { EditorBar } from "../-editor-bar.tsx";
import { isKind, KINDS } from "../-labels.ts";
import { NewerText } from "../-newer-text.tsx";
import type { DocumentKind, templateQuery } from "../-queries.ts";
import { TextEditor } from "../-text-editor.tsx";
import { LeaveGuard, useBackup } from "../-use-unsaved-text.tsx";

type Template = Awaited<
	ReturnType<NonNullable<ReturnType<typeof templateQuery>["queryFn"]>>
>;

/** Modelo não tem histórico de versões: gravar troca o texto, então o conflito avisa antes. */
export function TemplateEditor({ current }: { current: Template | null }) {
	const navigate = useNavigate();
	const queryClient = useQueryClient();
	const backup = useBackup(current ? `modelo:${current.id}` : "modelo:novo");
	const recovered =
		backup.recovered && backup.recovered.text !== (current?.content ?? "")
			? backup.recovered
			: null;
	const [showRecovered, setShowRecovered] = useState(recovered !== null);
	const [text, setText] = useState(recovered?.text ?? current?.content ?? "");
	const [name, setName] = useState(current?.name ?? "");
	const [kind, setKind] = useState<DocumentKind | null>(current?.kind ?? null);
	const [base, setBase] = useState({
		revision: recovered?.base ?? current?.revision ?? 0,
		name: current?.name ?? "",
		kind: current?.kind ?? null,
		content: current?.content ?? "",
	});
	const [tried, setTried] = useState(false);
	const [leaving, setLeaving] = useState<string | null>(null);

	const nameError =
		name.trim().length < 2 ? "Dê um nome ao modelo." : undefined;
	const kindError = kind === null ? "Escolha o tipo." : undefined;
	const dirty =
		leaving === null &&
		(text.trimEnd() !== base.content ||
			name.trim() !== base.name ||
			kind !== base.kind);
	const newer = current !== null && current.revision > base.revision;

	// biome-ignore lint/correctness/useExhaustiveDependencies: `backup` só depende do modelo
	useEffect(() => {
		if (dirty && text !== "") backup.keep(text, base.revision);
		else backup.clear();
	}, [dirty, text, base.revision]);

	const save = useMutation({
		meta: { inlineError: true },
		mutationFn: (input: {
			name: string;
			kind: DocumentKind;
			content: string;
			revision: number;
		}) => {
			const { revision, ...body } = input;
			return current
				? unwrap(
						api.PUT("/documents/templates/{id}", {
							params: { path: { id: current.id } },
							body: { ...body, revision },
						}),
					)
				: unwrap(api.POST("/documents/templates", { body }));
		},
		onSuccess(saved) {
			setBase(saved);
			setShowRecovered(false);
			toast.success("Modelo salvo.");
			if (!current) setLeaving(saved.id);
		},
		onSettled: () => queryClient.invalidateQueries({ queryKey: ["documents"] }),
	});
	// Só depois de a tela saber que está tudo salvo; senão ela perguntaria se quer sair.
	useEffect(() => {
		if (leaving) {
			void navigate({
				to: "/documentos/modelos/$id",
				params: { id: leaving },
				replace: true,
			});
		}
	}, [leaving, navigate]);

	function submit(revision: number) {
		setTried(true);
		if (nameError || kind === null) return;
		save.mutate({ name: name.trim(), kind, content: text, revision });
	}

	function open(template: Template) {
		setText(template.content);
		setName(template.name);
		setKind(template.kind);
		setBase(template);
		setShowRecovered(false);
		save.reset();
	}

	return (
		<>
			<LeaveGuard dirty={dirty} onDiscard={backup.clear} />
			<EditorBar
				title={current ? base.name : "Novo modelo"}
				status={
					dirty
						? "Há mudanças não salvas"
						: current
							? "Tudo salvo"
							: "Ainda não salvo"
				}
				saveLabel="Salvar modelo"
				canSave={dirty && !newer}
				saving={save.isPending}
				onSave={() => submit(base.revision)}
				onClose={() => void navigate({ to: "/documentos/modelos" })}
			/>
			<div className="mb-5 space-y-4 empty:hidden">
				<SessionExpired />
				{save.isError && !newer && (
					<Notice tone="danger" title="O modelo não foi salvo">
						{errorMessage(save.error)}
					</Notice>
				)}
				{current && newer && (
					<NewerText
						title="Este modelo mudou depois que você abriu"
						description={`Ele foi salvo em outra janela em ${formatInstant(current.updatedAt)}.${
							dirty
								? " Modelo não guarda versões antigas: se salvar o seu, o outro texto se perde."
								: ""
						}`}
						mine={text}
						theirs={current.content}
						dirty={dirty}
						openLabel="Abrir o que está salvo"
						saveLabel="Salvar o meu por cima"
						saving={save.isPending}
						onOpenTheirs={() => open(current)}
						onSaveMine={() => submit(current.revision)}
					/>
				)}
				{showRecovered && dirty && recovered && (
					<Notice tone="info" title="Recuperamos um texto que não foi salvo">
						<p>
							Você escreveu até {formatInstant(recovered.savedAt)}. Confira e
							salve.
						</p>
						<ConfirmAction
							trigger={<Button variant="outline">Descartar o texto</Button>}
							title="Descartar o texto recuperado?"
							description="O que você escreveu e não salvou será perdido."
							confirmLabel="Descartar"
							destructive
							onConfirm={async () => {
								if (current) open(current);
								else {
									setText("");
									setShowRecovered(false);
								}
							}}
						/>
					</Notice>
				)}
			</div>
			<div className="mb-5 grid gap-4 md:grid-cols-[1fr_16rem]">
				<Field label="Nome do modelo" error={tried ? nameError : undefined}>
					<Input
						value={name}
						maxLength={200}
						autoComplete="off"
						onChange={(event) => setName(event.currentTarget.value)}
					/>
				</Field>
				<Field label="Tipo" error={tried ? kindError : undefined}>
					<Select
						options={KINDS}
						value={kind}
						onValueChange={(value) => setKind(isKind(value) ? value : null)}
					/>
				</Field>
			</div>
			<TextEditor value={text} onChange={setText} />
		</>
	);
}
