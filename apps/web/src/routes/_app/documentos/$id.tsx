import { useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { QueryView } from "@/components/query-view.tsx";
import { useOrigin } from "../-came-from.tsx";
import { EditDocument } from "./-document-editor.tsx";
import { DocumentReader } from "./-document-reader.tsx";
import { documentQuery } from "./-queries.ts";

export const Route = createFileRoute("/_app/documentos/$id")({
	head: () => ({ meta: [{ title: "Documento · Rito" }] }),
	validateSearch: z.object({
		modo: z.enum(["editar"]).optional().catch(undefined),
		/** Versão antiga para ver ou, junto com `modo=editar`, para partir do texto dela. */
		versao: z.coerce.number().int().min(1).optional().catch(undefined),
	}),
	component: Document,
});

function Document() {
	const { id } = Route.useParams();
	const { modo, versao } = Route.useSearch();
	const origin = useOrigin({ to: "/documentos", label: "Documentos" });
	const query = useQuery(documentQuery(id));
	return (
		<QueryView query={query}>
			{(current) =>
				modo === "editar" ? (
					<EditDocument key={id} current={current} fromVersion={versao} />
				) : (
					<DocumentReader
						key={id}
						current={current}
						oldVersion={versao}
						origin={origin}
					/>
				)
			}
		</QueryView>
	);
}
