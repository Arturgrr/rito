import { ctxOf, errorResponses } from "@rito/module-kit";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import type { CreateFeeAgreementUseCase } from "../../../usecases/agreements/createFeeAgreement-usecase.ts";
import { agreementDetail, terms } from "../../schemas/agreement-schemas.ts";
import {
	description,
	idempotencyKey,
	notes,
} from "../../schemas/entry-schemas.ts";

export function createFeeAgreementController(
	useCase: CreateFeeAgreementUseCase,
): FastifyPluginAsyncZod {
	return async (app) => {
		app.post(
			"/agreements",
			{
				schema: {
					operationId: "createFeeAgreement",
					summary: "Cria um contrato de honorários e suas parcelas",
					body: z.object({
						idempotencyKey,
						clientId: z.uuid(),
						caseId: z.uuid().nullable().default(null),
						description,
						notes: notes.default(null),
						terms,
					}),
					response: { 201: agreementDetail, ...errorResponses },
				},
			},
			async (request, reply) =>
				reply
					.status(201)
					.send(await useCase.execute(ctxOf(request), request.body)),
		);
	};
}
