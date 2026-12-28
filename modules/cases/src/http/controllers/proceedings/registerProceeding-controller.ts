import { ctxOf, errorResponses, idParams } from "@rito/module-kit";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import type { RegisterProceedingUseCase } from "../../../usecases/proceedings/registerProceeding-usecase.ts";
import {
	proceedingDetail,
	proceedingFields,
} from "../../schemas/case-schemas.ts";

export function registerProceedingController(
	useCase: RegisterProceedingUseCase,
): FastifyPluginAsyncZod {
	return async (app) => {
		app.post(
			"/:id/proceedings",
			{
				schema: {
					operationId: "registerProceeding",
					summary: "Cadastra o processo no caso e começa a monitorar",
					params: idParams,
					body: proceedingFields.extend({
						cnjNumber: z
							.string()
							.trim()
							.min(20)
							.max(40)
							.describe("Número CNJ, com ou sem pontuação"),
					}),
					response: { 201: proceedingDetail, ...errorResponses },
				},
			},
			async (request, reply) =>
				reply
					.status(201)
					.send(
						await useCase.execute(
							ctxOf(request),
							request.params.id,
							request.body,
						),
					),
		);
	};
}
