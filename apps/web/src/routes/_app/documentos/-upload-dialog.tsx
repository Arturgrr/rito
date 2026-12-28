import { Button } from "@rito/ui/components/button";
import type { ComboboxOption } from "@rito/ui/components/combobox";
import { Combobox } from "@rito/ui/components/combobox";
import {
	Dialog,
	DialogClose,
	DialogContent,
	DialogFooter,
	DialogTrigger,
} from "@rito/ui/components/dialog";
import { Field } from "@rito/ui/components/field";
import { Notice } from "@rito/ui/components/notice";
import { toast } from "@rito/ui/components/toast";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { FileIcon, UploadIcon } from "lucide-react";
import { useRef, useState } from "react";
import { SessionExpired } from "@/components/session-expired.tsx";
import { errorMessage } from "@/lib/api.ts";
import { useCaseOptions, useClientOptions } from "@/lib/case-client.ts";
import { ACCEPT, fileProblem, formatBytes, uploadFile } from "./-upload.ts";
import { useTypedText } from "./-use-unsaved-text.tsx";

export function UploadDialog({
	initialCase,
	initialClient,
}: {
	initialCase: ComboboxOption | null;
	initialClient: ComboboxOption | null;
}) {
	const [open, setOpen] = useState(false);
	const [sending, setSending] = useState(false);
	return (
		<Dialog
			open={open}
			// No meio do envio, só o botão "Cancelar envio" interrompe.
			onOpenChange={(next) => sending || setOpen(next)}
		>
			<DialogTrigger
				render={
					<Button>
						<UploadIcon aria-hidden />
						Enviar arquivo
					</Button>
				}
			/>
			<DialogContent title="Enviar arquivo">
				<UploadForm
					initialCase={initialCase}
					initialClient={initialClient}
					onSending={setSending}
					onDone={() => setOpen(false)}
				/>
			</DialogContent>
		</Dialog>
	);
}

function UploadForm({
	initialCase,
	initialClient,
	onSending,
	onDone,
}: {
	initialCase: ComboboxOption | null;
	initialClient: ComboboxOption | null;
	onSending: (sending: boolean) => void;
	onDone: () => void;
}) {
	const queryClient = useQueryClient();
	const cases = useCaseOptions();
	const clients = useClientOptions();
	const picker = useRef<HTMLInputElement>(null);
	const abort = useRef<AbortController | null>(null);
	const [file, setFile] = useState<File | null>(null);
	const [legalCase, setLegalCase] = useState(initialCase);
	const [client, setClient] = useState(initialClient);
	const [progress, setProgress] = useState(0);
	const [tried, setTried] = useState(false);
	const problem = file && fileProblem(file);
	useTypedText(file !== null);

	const upload = useMutation({
		meta: { inlineError: true },
		mutationFn: (selected: File) => {
			abort.current = new AbortController();
			setProgress(0);
			onSending(true);
			return uploadFile({
				file: selected,
				caseId: legalCase?.value ?? null,
				clientId: client?.value ?? null,
				signal: abort.current.signal,
				onProgress: setProgress,
			});
		},
		onSettled: () => onSending(false),
		async onSuccess() {
			await queryClient.invalidateQueries({ queryKey: ["documents", "files"] });
			toast.success("Arquivo enviado.");
			onDone();
		},
	});
	const cancelled =
		upload.error instanceof DOMException && upload.error.name === "AbortError";
	const percent = Math.round(progress * 100);
	const linked = Boolean(legalCase || client);

	return (
		<form
			className="flex flex-col gap-5"
			onSubmit={(event) => {
				event.preventDefault();
				event.stopPropagation();
				setTried(true);
				if (file && !problem && linked) upload.mutate(file);
			}}
		>
			<SessionExpired />
			{upload.isError && (
				<Notice tone={cancelled ? "info" : "danger"}>
					{cancelled ? "Envio cancelado." : errorMessage(upload.error)}
				</Notice>
			)}
			<div className="space-y-2">
				<input
					ref={picker}
					type="file"
					accept={ACCEPT}
					className="hidden"
					aria-label="Arquivo"
					onChange={(event) => {
						const [chosen] = event.currentTarget.files ?? [];
						if (chosen) setFile(chosen);
						upload.reset();
						// Escolher o mesmo arquivo de novo também precisa avisar.
						event.currentTarget.value = "";
					}}
				/>
				{file && (
					<p className="flex items-center gap-2 wrap-anywhere">
						<FileIcon aria-hidden className="size-5 shrink-0" />
						{file.name} ({formatBytes(file.size)})
					</p>
				)}
				<Button
					variant="outline"
					disabled={upload.isPending}
					onClick={() => picker.current?.click()}
				>
					{file ? "Trocar arquivo" : "Escolher arquivo"}
				</Button>
				<p className="text-muted-foreground text-sm">
					PDF, foto, Word, Excel ou ODT, até 50 MB.
				</p>
				{(problem || (tried && !file)) && (
					<p role="alert" className="text-destructive">
						{problem || "Escolha um arquivo."}
					</p>
				)}
			</div>
			<Field label="Caso">
				<Combobox
					{...cases}
					value={legalCase}
					onValueChange={setLegalCase}
					disabled={upload.isPending}
				/>
			</Field>
			<Field
				label="Cliente"
				error={tried && !linked ? "Escolha um caso ou um cliente." : undefined}
			>
				<Combobox
					{...clients}
					value={client}
					onValueChange={setClient}
					disabled={upload.isPending}
				/>
			</Field>
			{upload.isPending && (
				<div className="space-y-2">
					<progress
						value={progress}
						max={1}
						aria-label="Envio do arquivo"
						className="bg-secondary [&::-moz-progress-bar]:bg-primary [&::-webkit-progress-bar]:bg-secondary [&::-webkit-progress-value]:bg-primary h-3 w-full appearance-none overflow-hidden rounded-full"
					/>
					<p role="status">
						{percent < 100 ? `Enviando: ${percent}%` : "Conferindo o arquivo…"}
					</p>
				</div>
			)}
			<DialogFooter>
				{upload.isPending ? (
					<Button
						variant="outline"
						onClick={() =>
							abort.current?.abort(new DOMException("", "AbortError"))
						}
					>
						Cancelar envio
					</Button>
				) : (
					<>
						<DialogClose render={<Button variant="outline">Cancelar</Button>} />
						<Button type="submit">Enviar</Button>
					</>
				)}
			</DialogFooter>
		</form>
	);
}
