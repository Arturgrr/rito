import { errorResponses } from "@rito/module-kit";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import type { GetMeUseCase } from "../../../usecases/access/getMe-usecase.ts";

const me = z.object({
	user: z.object({ id: z.uuid(), name: z.string(), email: z.email() }),
	tenant: z.object({ id: z.uuid(), name: z.string() }).nullable(),
	role: z.enum(["owner", "admin", "member"]).nullable(),
	twoFactorEnabled: z.boolean(),
	/** Sem provedor de e-mail, avisos e recuperação de senha não chegam. */
	emailConfigured: z.boolean(),
});

export function getMeController(useCase: GetMeUseCase): FastifyPluginAsyncZod {
	return async (app) => {
		app.get(
			"/me",
			{
				config: { access: "session" },
				schema: {
					operationId: "getMe",
					summary: "Usuário conectado",
					response: { 200: me, ...errorResponses },
				},
			},
			(request) => useCase.execute(request.headers),
		);
	};
}
