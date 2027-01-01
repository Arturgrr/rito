import { Button } from "@rito/ui/components/button";
import { ArrowLeftIcon } from "lucide-react";

/** Fica no alto da tela: em texto longo, salvar precisa estar sempre à mão. */
export function EditorBar({
	title,
	status,
	saveLabel,
	canSave,
	saving,
	onSave,
	onClose,
}: {
	title: string;
	status: string;
	saveLabel: string;
	canSave: boolean;
	saving: boolean;
	onSave: () => void;
	onClose: () => void;
}) {
	return (
		<header className="bg-background sticky top-0 z-30 -mx-4 mb-4 flex flex-wrap items-center gap-x-3 gap-y-2 border-b px-4 py-3 sm:-mx-6 sm:px-6 lg:-mx-10 lg:-mt-10 lg:px-10">
			<Button
				variant="ghost"
				size="icon"
				aria-label="Voltar"
				className="-ml-2"
				onClick={onClose}
			>
				<ArrowLeftIcon aria-hidden />
			</Button>
			<div className="min-w-0 flex-1 basis-28">
				<h1 className="truncate text-lg leading-tight font-semibold">
					{title}
				</h1>
				<p role="status" className="text-muted-foreground text-sm">
					{status}
				</p>
			</div>
			<Button disabled={!canSave} pending={saving} onClick={onSave}>
				{saveLabel}
			</Button>
		</header>
	);
}
