import {
	ctxOf,
	errorResponses,
	idParams,
	plausibleDate,
} from "@rito/module-kit";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import type { RecordDocumentFilingUseCase } from "../../../usecases/documents/recordDocumentFiling-usecase.ts";

export function recordDocumentFilingController(
	useCase: RecordDocumentFilingUseCase,
): FastifyPluginAsyncZod {
	return async (app) => {
		app.put(
			"/:id/filing",
			{
				schema: {
					operationId: "recordDocumentFiling",
					summary: "Registra, ou corrige, o protocolo feito fora do Rito",
					params: idParams,
					body: z.object({
						filedOn: plausibleDate,
						protocolNumber: z.string().trim().min(1).max(100),
					}),
					response: { 204: z.null(), ...errorResponses },
				},
			},
			async (request, reply) => {
				await useCase.execute(ctxOf(request), request.params.id, request.body);
				return reply.status(204).send(null);
			},
		);
	};
}
