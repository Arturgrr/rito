import { Button } from "@rito/ui/components/button";
import { CopyButton } from "@rito/ui/components/copy-button";
import { Notice } from "@rito/ui/components/notice";
import { DownloadIcon } from "lucide-react";

/** Só existem nesta tela: o servidor guarda os códigos cifrados e não mostra de novo. */
export function BackupCodes({ codes }: { codes: string[] }) {
	const text = codes.join("\n");

	function download() {
		const content = `Códigos reserva do Rito\n\nCada código vale uma vez só. Use quando estiver sem o celular.\n\n${text}\n`;
		const url = URL.createObjectURL(
			new Blob([content], { type: "text/plain;charset=utf-8" }),
		);
		const link = document.createElement("a");
		link.href = url;
		link.download = "codigos-reserva-rito.txt";
		link.click();
		URL.revokeObjectURL(url);
	}

	return (
		<div className="space-y-4">
			<Notice tone="warning" title="Guarde agora: eles não aparecem de novo">
				Se perder o celular, é com um destes códigos que você entra. Guarde em
				lugar seguro, fora do celular.
			</Notice>
			<ul
				aria-label="Códigos reserva"
				className="bg-muted grid grid-cols-2 gap-x-4 gap-y-2 rounded-lg p-4 font-mono"
			>
				{codes.map((code) => (
					<li key={code}>{code}</li>
				))}
			</ul>
			<div className="flex flex-wrap gap-3">
				<Button variant="outline" onClick={download}>
					<DownloadIcon aria-hidden />
					Baixar arquivo
				</Button>
				<CopyButton text={text}>Copiar códigos</CopyButton>
			</div>
		</div>
	);
}
