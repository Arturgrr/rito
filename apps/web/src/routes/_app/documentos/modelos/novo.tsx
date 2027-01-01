import { createFileRoute } from "@tanstack/react-router";
import { TemplateEditor } from "./-template-editor.tsx";

export const Route = createFileRoute("/_app/documentos/modelos/novo")({
	head: () => ({ meta: [{ title: "Novo modelo · Rito" }] }),
	component: () => <TemplateEditor current={null} />,
});
