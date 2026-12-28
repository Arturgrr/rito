import type { DocumentsApi } from "@rito/contracts";
import type { ModuleDb } from "@rito/db";
import type { ModuleDefinition } from "@rito/module-kit";
import { z } from "zod";
import { documentTools } from "./agent-tools.ts";
import { createDocumentService } from "./core/document-service.ts";
import { createFileService } from "./core/file-service.ts";
import type { DocumentsDeps } from "./core/links.ts";
import { createTemplateService } from "./core/template-service.ts";
import { documentsRoutes } from "./http/routes.ts";
import { createLocalStorage } from "./storage/local.ts";
import { createS3Client, createS3Storage } from "./storage/s3.ts";
import type { FileStorage } from "./storage/storage.ts";

export type { DocumentsDeps } from "./core/links.ts";

const S3_REQUIRED = [
	"DOCUMENTS_S3_BUCKET",
	"DOCUMENTS_S3_ACCESS_KEY_ID",
	"DOCUMENTS_S3_SECRET_ACCESS_KEY",
] as const;

/** Com S3 completo, os anexos vão para o S3; senão, para a pasta local. Sem nenhum, anexar fica desligado. */
export const documentsEnv = z
	.object({
		/** Só para serviços compatíveis (R2, MinIO). Na AWS, deixe vazio. */
		DOCUMENTS_S3_ENDPOINT: z.url({ protocol: /^https?$/ }).optional(),
		DOCUMENTS_S3_REGION: z.string().default("auto"),
		DOCUMENTS_S3_BUCKET: z.string().optional(),
		DOCUMENTS_S3_ACCESS_KEY_ID: z.string().optional(),
		DOCUMENTS_S3_SECRET_ACCESS_KEY: z.string().optional(),
		DOCUMENTS_STORAGE_DIR: z.string().optional(),
	})
	.superRefine((env, issues) => {
		const usesS3 =
			env.DOCUMENTS_S3_ENDPOINT !== undefined ||
			S3_REQUIRED.some((name) => env[name]);
		for (const name of S3_REQUIRED) {
			if (!usesS3 || env[name]) continue;
			issues.addIssue({
				code: "custom",
				path: [name],
				message: "obrigatório quando o S3 está configurado",
			});
		}
	});

function createStorage(env: z.output<typeof documentsEnv>): FileStorage | null {
	const {
		DOCUMENTS_S3_BUCKET: bucket,
		DOCUMENTS_S3_ACCESS_KEY_ID: accessKeyId,
		DOCUMENTS_S3_SECRET_ACCESS_KEY: secretAccessKey,
	} = env;
	if (bucket && accessKeyId && secretAccessKey) {
		const client = createS3Client({
			endpoint: env.DOCUMENTS_S3_ENDPOINT,
			region: env.DOCUMENTS_S3_REGION,
			bucket,
			accessKeyId,
			secretAccessKey,
		});
		return createS3Storage(client, bucket);
	}
	return env.DOCUMENTS_STORAGE_DIR
		? createLocalStorage(env.DOCUMENTS_STORAGE_DIR)
		: null;
}

export const documentsModule = {
	database: {
		name: "documents",
		agentInsertable: {
			documents: "created_by_kind = 'agent'",
			document_versions: "author_kind = 'agent'",
		},
	},
	env: documentsEnv,
	create({ db, deps, env, logger }) {
		const storage = createStorage(env);
		const templates = createTemplateService({ db });
		const documents = createDocumentService({
			db,
			deps,
			templates,
			logger,
		});
		const files = createFileService({ db, deps, logger, storage });
		return {
			api: documents.api,
			routes: {
				documents: documentsRoutes({ documents, templates, files }),
			},
			agentTools: documentTools(documents, templates),
			jobs: [
				{
					name: "purge-deleted-files",
					cron: "15 3 * * *",
					run: (ctx) => files.purgeDeleted(ctx),
				},
			],
			async health() {
				if (!storage) {
					return {
						status: "degraded",
						detail:
							"Armazenamento de arquivos não configurado: não dá para anexar nem baixar arquivos.",
					};
				}
				try {
					await storage.check();
					return { status: "ok" };
				} catch (error) {
					logger.error({ err: error }, "file storage check failed");
					return {
						status: "degraded",
						detail: "O armazenamento de arquivos não está respondendo.",
					};
				}
			},
		};
	},
} satisfies ModuleDefinition<
	ModuleDb,
	typeof documentsEnv,
	DocumentsDeps,
	DocumentsApi
>;
