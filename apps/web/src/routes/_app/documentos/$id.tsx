import { useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { QueryView } from "@/components/query-view.tsx";
import { DocumentEditor } from "./-document-editor.tsx";
import { DocumentReader } from "./-document-reader.tsx";
import {
	type DocumentWithContent,
	documentQuery,
	versionQuery,
} from "./-queries.ts";

export const Route = createFileRoute("/_app/documentos/$id")({
	head: () => ({ meta: [{ title: "Documento · Rito" }] }),
	validateSearch: z.object({
		modo: z.enum(["editar"]).optional().catch(undefined),
		/** Versão antiga para ver ou, junto com `modo=editar`, para voltar a usar. */
		versao: z.coerce.number().int().min(1).optional().catch(undefined),
	}),
	component: Document,
});

function Document() {
	const { id } = Route.useParams();
	const { modo, versao } = Route.useSearch();
	const query = useQuery(documentQuery(id));
	return (
		<QueryView query={query}>
			{(current) =>
				modo !== "editar" ? (
					<DocumentReader key={id} current={current} oldVersion={versao} />
				) : versao === undefined ? (
					<DocumentEditor key={id} current={current} />
				) : (
					<EditFromVersion key={id} current={current} number={versao} />
				)
			}
		</QueryView>
	);
}

function EditFromVersion({
	current,
	number,
}: {
	current: DocumentWithContent;
	number: number;
}) {
	const { id } = current.document;
	const old = useQuery(versionQuery(id, number));
	return (
		<QueryView query={old}>
			{({ content }) => (
				<DocumentEditor current={current} startText={content} />
			)}
		</QueryView>
	);
}
