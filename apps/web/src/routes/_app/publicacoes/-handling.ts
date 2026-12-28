import type { Deadline } from "../prazos/-queries.ts";

/** O que perguntar antes de marcar a publicação como tratada. `undefined`: não deu para ler os prazos. */
export function checkBeforeHandling(
	deadlines: readonly Pick<Deadline, "status">[] | undefined,
): { title: string; message: string } | null {
	if (!deadlines) {
		return {
			title: "Não deu para conferir os prazos desta publicação",
			message: "Veja se há prazo a cumprir antes de marcar.",
		};
	}
	if (deadlines.length === 0) {
		return {
			title: "Nenhum prazo foi criado a partir desta publicação",
			message: "Marcar mesmo assim?",
		};
	}
	const waiting = deadlines.filter(({ status }) => status === "proposed");
	if (waiting.length === 0) return null;
	return {
		title:
			waiting.length === 1
				? "1 prazo desta publicação falta confirmar"
				: `${waiting.length} prazos desta publicação faltam confirmar`,
		message: "Marcar como tratada não confirma nem dispensa prazo.",
	};
}
