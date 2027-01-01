import { ctxOf, errorResponses, idParams } from "@rito/module-kit";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import type { SetCaseAgentAccessUseCase } from "../../../usecases/cases/setCaseAgentAccess-usecase.ts";
import { caseDetail } from "../../schemas/case-schemas.ts";

export function setCaseAgentAccessController(
	useCase: SetCaseAgentAccessUseCase,
): FastifyPluginAsyncZod {
	return async (app) => {
		app.put(
			"/:id/agent-access",
			{
				schema: {
					operationId: "setCaseAgentAccess",
					summary: "Libera ou esconde um caso dos agentes de IA",
					params: idParams,
					body: z.object({ allowed: z.boolean() }),
					response: { 200: caseDetail, ...errorResponses },
				},
			},
			(request) =>
				useCase.execute(
					ctxOf(request),
					request.params.id,
					request.body.allowed,
				),
		);
	};
}
