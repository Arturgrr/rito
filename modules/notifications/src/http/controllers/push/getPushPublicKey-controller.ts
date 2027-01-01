import { errorResponses } from "@rito/module-kit";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import type { GetPushPublicKeyUseCase } from "../../../usecases/push/getPushPublicKey-usecase.ts";

export function getPushPublicKeyController(
	useCase: GetPushPublicKeyUseCase,
): FastifyPluginAsyncZod {
	return async (app) => {
		app.get(
			"/push/public-key",
			{
				schema: {
					operationId: "getPushPublicKey",
					summary: "Chave pública para ativar o push; nula se não configurado",
					response: {
						200: z.object({ publicKey: z.string().nullable() }),
						...errorResponses,
					},
				},
			},
			() => useCase.execute(),
		);
	};
}
