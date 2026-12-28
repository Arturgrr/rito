import { errorResponses } from "@rito/module-kit";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import type { GetSetupStatusUseCase } from "../../../usecases/setup/getSetupStatus-usecase.ts";

export function getSetupStatusController(
	useCase: GetSetupStatusUseCase,
): FastifyPluginAsyncZod {
	return async (app) => {
		app.get(
			"/setup",
			{
				config: { access: "public" },
				schema: {
					operationId: "getSetupStatus",
					summary: "Diz se falta a configuração inicial",
					response: {
						200: z.object({ needed: z.boolean() }),
						...errorResponses,
					},
				},
			},
			() => useCase.execute(),
		);
	};
}
