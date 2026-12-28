import { Button } from "@rito/ui/components/button";
import { ConfirmAction } from "@rito/ui/components/confirm-action";
import { CopyButton } from "@rito/ui/components/copy-button";
import { Notice } from "@rito/ui/components/notice";
import { toast } from "@rito/ui/components/toast";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Navigate, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { QueryView } from "@/components/query-view.tsx";
import { SessionExpired } from "@/components/session-expired.tsx";
import { api, errorMessage, unwrap } from "@/lib/api.ts";
import { formatInstant } from "@/lib/format.ts";
import { useMemberName } from "@/lib/members.ts";
import { useDebouncedValue } from "@/lib/use-debounced-value.ts";
import { EditorBar } from "./-editor-bar.tsx";
import { NewerText } from "./-newer-text.tsx";
import { FilledPaper } from "./-paper.tsx";
import {
	type DocumentDetails,
	type DocumentWithContent,
	previewQuery,
	textPreviewQuery,
	versionQuery,
} from "./-queries.ts";
import { TextEditor } from "./-text-editor.tsx";
import { LeaveGuard, useBackup } from "./-use-unsaved-text.tsx";

/**
 * `fromVersion`: começa do texto dessa versão antiga. Ele é lido uma vez e sai do endereço, porque recarregar
 * a tela depois traria a versão antiga de volta por cima do que foi escrito.
 */
export function EditDocument({
	current,
	fromVersion,
}: {
	current: DocumentWithContent;
	fromVersion: number | undefined;
}) {
	const { id } = current.document;
	const [number] = useState(fromVersion);
	const old = useQuery({
		...versionQuery(id, number ?? 0),
		enabled: number !== undefined,
	});
	if (number === undefined) return <DocumentEditor current={current} />;
	return (
		<QueryView query={old}>
			{({ content }) => (
				<DocumentEditor
					current={current}
					start={{ version: number, text: content }}
				/>
			)}
		</QueryView>
	);
}

function DocumentEditor({
	current,
	start,
}: {
	/** Sempre a versão mais nova que a API conhece; muda sozinha se alguém salvar. */
	current: DocumentWithContent;
	/** Versão antiga escolhida para voltar a usar. */
	start?: { version: number; text: string };
}) {
	const { document, version, content } = current;
	const { id } = document;
	const navigate = useNavigate();
	const queryClient = useQueryClient();
	const memberName = useMemberName();
	const backup = useBackup(id);
	const recovered =
		backup.recovered &&
		backup.recovered.text !== content &&
		backup.recovered.text !== start?.text
			? backup.recovered
			: null;
	const [showRecovered, setShowRecovered] = useState(recovered !== null);
	const [text, setText] = useState(recovered?.text ?? start?.text ?? content);
	/** Versão de que este texto partiu, e como ela era. */
	const [base, setBase] = useState({
		number: recovered?.base ?? version.number,
		content,
	});
	const preview = useQuery(previewQuery(id, base.number));

	const starting = start !== undefined;
	useEffect(() => {
		if (!starting) return;
		void navigate({
			to: "/documentos/$id",
			params: { id },
			search: { modo: "editar" },
			replace: true,
			ignoreBlocker: true,
		});
	}, [starting, navigate, id]);

	const newer = version.number > base.number;
	// O envio pode ter dado certo sem a resposta chegar: aí a versão "nova" é este mesmo texto.
	const alreadySaved = newer && content === text.trimEnd();
	useEffect(() => {
		if (alreadySaved) setBase({ number: version.number, content });
	}, [alreadySaved, version.number, content]);
	const dirty = text.trimEnd() !== base.content;

	// biome-ignore lint/correctness/useExhaustiveDependencies: `backup` só depende do documento
	useEffect(() => {
		if (dirty) backup.keep(text, base.number);
		else backup.clear();
	}, [dirty, text, base.number]);

	const save = useMutation({
		meta: { inlineError: true },
		mutationFn: (input: { text: string; baseVersion: number }) =>
			unwrap(
				api.POST("/documents/{id}/versions", {
					params: { path: { id } },
					body: { baseVersion: input.baseVersion, content: input.text },
				}),
			),
		onSuccess(saved, input) {
			setBase({ number: saved.number, content: input.text.trimEnd() });
			setShowRecovered(false);
			toast.success(`Versão ${saved.number} salva.`);
		},
		// Também na falha: se foi conflito, é a releitura que traz a versão nova.
		onSettled: () => queryClient.invalidateQueries({ queryKey: ["documents"] }),
	});

	function open(next: { number: number; content: string }) {
		setText(next.content);
		setBase(next);
		setShowRecovered(false);
		save.reset();
	}

	const latest = { number: version.number, content };
	if (document.status !== "draft" && !dirty) {
		// Endereço de edição guardado ou aprovado sem nada escrito aqui: só dá para ler.
		return (
			<Navigate to="/documentos/$id" params={{ id }} search={{}} replace />
		);
	}
	return (
		<>
			<LeaveGuard dirty={dirty} onDiscard={backup.clear} />
			<EditorBar
				title={document.title}
				status={
					dirty ? "Há texto não salvo" : `Versão ${base.number}, tudo salvo`
				}
				saveLabel="Salvar versão"
				canSave={dirty && !newer && document.status === "draft"}
				saving={save.isPending}
				onSave={() => save.mutate({ text, baseVersion: base.number })}
				onClose={() =>
					void navigate({ to: "/documentos/$id", params: { id }, search: {} })
				}
			/>
			<div className="mb-5 space-y-4 empty:hidden">
				<SessionExpired />
				{document.status !== "draft" && (
					<Notice tone="danger" title="Este documento não é mais um rascunho">
						<p>
							Ele foi aprovado em outra janela. Para salvar, reabra o documento.
							Se quiser guardar o que escreveu, copie o texto.
						</p>
						<CopyButton text={text}>Copiar meu texto</CopyButton>
					</Notice>
				)}
				{save.isError && !newer && (
					<Notice tone="danger" title="A versão não foi salva">
						{errorMessage(save.error)}
					</Notice>
				)}
				{newer && !alreadySaved && document.status === "draft" && (
					<NewerText
						title={
							dirty
								? "Outra versão foi salva enquanto você escrevia"
								: "Existe uma versão mais nova"
						}
						description={`A versão ${version.number} foi ${
							version.authorKind === "agent"
								? "escrita por agente de IA"
								: `salva por ${memberName(version.authorUserId)}`
						} em ${formatInstant(version.createdAt)}.${
							dirty ? " O seu texto ainda não foi salvo." : ""
						}`}
						mine={text}
						theirs={content}
						dirty={dirty}
						openLabel={`Abrir a versão ${version.number}`}
						saveLabel={`Salvar o meu como versão ${version.number + 1}`}
						saving={save.isPending}
						onOpenTheirs={() => open(latest)}
						onSaveMine={() =>
							save.mutate({ text, baseVersion: version.number })
						}
					/>
				)}
				{showRecovered && dirty && recovered && (
					<Notice tone="info" title="Recuperamos um texto que não foi salvo">
						<p>
							Você escreveu até {formatInstant(recovered.savedAt)}. Confira e
							salve.
						</p>
						<ConfirmAction
							trigger={
								<Button variant="outline">
									{start
										? `Usar a versão ${start.version}`
										: "Voltar à versão salva"}
								</Button>
							}
							title="Descartar o texto recuperado?"
							description="O que você escreveu depois da última versão salva será perdido."
							confirmLabel="Descartar"
							destructive
							onConfirm={async () => {
								open(latest);
								if (start) setText(start.text);
							}}
						/>
					</Notice>
				)}
			</div>
			<TextEditor
				value={text}
				onChange={setText}
				missingFields={
					new Set(preview.data?.missingFields.map(({ field }) => field))
				}
				filledPreview={<FilledText document={document} text={text} />}
			/>
		</>
	);
}

function FilledText({
	document,
	text,
}: {
	document: DocumentDetails;
	text: string;
}) {
	const preview = useQuery(
		textPreviewQuery(useDebouncedValue(text, 800), document),
	);
	return (
		<QueryView query={preview}>
			{({ html }) => <FilledPaper html={html} />}
		</QueryView>
	);
}
