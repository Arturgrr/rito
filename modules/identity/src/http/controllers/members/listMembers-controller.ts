import { ctxOf, errorResponses } from "@rito/module-kit";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import type { ListMembersUseCase } from "../../../usecases/members/listMembers-usecase.ts";

const memberView = z.object({
	userId: z.uuid(),
	name: z.string(),
	email: z.string(),
	role: z.enum(["owner", "admin", "member"]),
});

export function listMembersController(
	useCase: ListMembersUseCase,
): FastifyPluginAsyncZod {
	return async (app) => {
		app.get(
			"/members",
			{
				schema: {
					operationId: "listMembers",
					summary: "Pessoas do escritório",
					response: { 200: z.array(memberView), ...errorResponses },
				},
			},
			(request) => useCase.execute(ctxOf(request)),
		);
	};
}
