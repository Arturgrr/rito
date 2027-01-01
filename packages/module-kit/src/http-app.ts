import Fastify, {
	type FastifyInstance,
	type FastifyServerOptions,
} from "fastify";
import {
	hasZodFastifySchemaValidationErrors,
	isResponseSerializationError,
	serializerCompiler,
	validatorCompiler,
	type ZodTypeProvider,
} from "fastify-type-provider-zod";
import { ZodError } from "zod";
import { AppError } from "./errors.ts";

/** Fastify com validação Zod e o formato único de erro. Usado pelo servidor e pelos testes de módulo. */
export function createHttpApp(options: FastifyServerOptions = {}) {
	const app = Fastify(options).withTypeProvider<ZodTypeProvider>();
	app.setValidatorCompiler(validatorCompiler);
	app.setSerializerCompiler(serializerCompiler);
	app.decorateRequest("ritoContext", null);
	// O PostgreSQL não guarda o caractere nulo; sem isto o erro sairia como falha interna.
	app.addHook("preValidation", async (request) => {
		const sent = [request.body, request.query, request.params];
		if (!Buffer.isBuffer(request.body) && hasNullCharacter(sent)) {
			throw new AppError("invalid_input", "O texto tem um caractere inválido.");
		}
	});
	installErrorHandler(app as unknown as FastifyInstance);
	return app;
}

function hasNullCharacter(value: unknown): boolean {
	if (typeof value === "string") return value.includes("\0");
	if (typeof value !== "object" || value === null) return false;
	return Object.values(value).some(hasNullCharacter);
}

function installErrorHandler(app: FastifyInstance) {
	app.setNotFoundHandler((request, reply) =>
		reply.status(404).send({
			code: "not_found",
			message: "Endereço não encontrado.",
			requestId: request.id,
		}),
	);
	app.setErrorHandler((error, request, reply) => {
		const requestId = request.id;
		if (error instanceof AppError) {
			return reply.status(error.status).send({
				code: error.code,
				message: error.message,
				requestId,
				details: error.details,
			});
		}
		if (hasZodFastifySchemaValidationErrors(error)) {
			return reply.status(400).send({
				code: "invalid_input",
				message: "Confira os campos enviados.",
				requestId,
				details: {
					fields: error.validation.map((issue) => ({
						path: issue.instancePath,
						message: issue.message,
					})),
				},
			});
		}
		if (error instanceof ZodError) {
			request.log.error({ err: error }, "zod error outside route validation");
		} else if (isResponseSerializationError(error)) {
			request.log.error({ err: error }, "response does not match its schema");
		} else {
			const status = (error as { statusCode?: number }).statusCode;
			if (status && status >= 400 && status < 500) {
				return reply.status(status).send({
					code: status === 429 ? "rate_limited" : "invalid_input",
					message:
						status === 429
							? "Muitas tentativas. Aguarde um pouco."
							: "Pedido inválido.",
					requestId,
				});
			}
			request.log.error({ err: error }, "unhandled error");
		}
		return reply.status(500).send({
			code: "internal",
			message: "Algo deu errado. Tente de novo em instantes.",
			requestId,
		});
	});
}
