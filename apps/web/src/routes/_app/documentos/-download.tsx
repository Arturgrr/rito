import { Button, type ButtonProps } from "@rito/ui/components/button";
import { api, errorMessage, unwrap } from "@/lib/api.ts";
import { useDownload } from "./-mutations.ts";

/** Botão de baixar. Se falhar, o motivo aparece logo abaixo dele, na própria tela. */
export function DownloadButton({
	name,
	load,
	...button
}: Omit<ButtonProps, "name" | "pending" | "onClick"> & {
	/** Nome do arquivo no computador da pessoa. */
	name: string;
	load: () => Promise<Blob>;
}) {
	const download = useDownload();
	return (
		<>
			<Button
				{...button}
				pending={download.isPending}
				onClick={() => download.mutate({ name, load })}
			/>
			{download.isError && (
				<p role="alert" className="text-destructive basis-full">
					Não deu para baixar. {errorMessage(download.error)}
				</p>
			)}
		</>
	);
}

export const loadFile = (id: string) => () =>
	unwrap(
		api.GET("/documents/files/{id}/download", {
			params: { path: { id } },
			parseAs: "blob",
		}),
	);
