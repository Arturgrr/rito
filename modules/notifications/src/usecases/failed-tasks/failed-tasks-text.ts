import { plural } from "../text.ts";

export const failedTasksText = (count: number) => ({
	title: `O Rito não conseguiu concluir ${plural(count, "tarefa interna", "tarefas internas")}`,
	consequence: "Prazos ou avisos podem estar faltando.",
});
