import type { RequestContext } from "@rito/module-kit";

/** Trabalho interno que esgotou as tentativas: um prazo, aviso ou registro pode ter ficado para trás. */
export interface FailedTask {
	id: string;
	module: string;
	task: string;
	failedAt: string;
}

export interface SystemApi {
	listFailedTasks(ctx: RequestContext): Promise<FailedTask[]>;
}
