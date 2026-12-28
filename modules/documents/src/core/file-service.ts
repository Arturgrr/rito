import { createHash } from "node:crypto";
import { createWriteStream } from "node:fs";
import { mkdtemp, open, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import type { ModuleDb } from "@rito/db";
import {
	AppError,
	assertHuman,
	assertNotAgent,
	type Logger,
	notFound,
	type RequestContext,
} from "@rito/module-kit";
import { and, asc, desc, eq, gt, isNull, lte } from "drizzle-orm";
import { files } from "../persistence/schema.ts";
import type { FileStorage } from "../storage/storage.ts";
import { newObjectKey } from "../storage/storage.ts";
import { stripControl } from "./content.ts";
import { detectFileType } from "./file-type.ts";
import { assertLinks, type DocumentsDeps } from "./links.ts";

export const MAX_FILE_BYTES = 50 * 1024 * 1024;
/** Tempo para se arrepender de uma exclusão. */
const KEEP_DELETED_MS = 30 * 24 * 60 * 60 * 1000;
const PURGE_BATCH = 200;

export interface FileView {
	id: string;
	caseId: string | null;
	clientId: string | null;
	name: string;
	mediaType: string;
	sizeBytes: number;
	sha256: string;
	uploadedByUserId: string;
	createdAt: string;
}

export type FileService = ReturnType<typeof createFileService>;

/** Anexos são só para pessoa: nenhum caso de uso aqui aceita agente de IA. */
export function createFileService(input: {
	db: ModuleDb;
	deps: DocumentsDeps;
	logger: Logger;
	/** `null` quando nem S3 nem pasta local foram configurados. */
	storage: FileStorage | null;
	maxFileBytes?: number;
	now?: () => Date;
}) {
	const { deps, logger } = input;
	const now = input.now ?? (() => new Date());
	const maxFileBytes = input.maxFileBytes ?? MAX_FILE_BYTES;
	const { run } = input.db;

	const tooLarge = () =>
		new AppError(
			"invalid_input",
			`O arquivo passa do limite de ${Math.floor(maxFileBytes / 1024 / 1024)} MB.`,
		);

	function requireStorage(): FileStorage {
		if (input.storage) return input.storage;
		throw new AppError(
			"external_unavailable",
			"O armazenamento de arquivos ainda não foi configurado no servidor.",
		);
	}

	async function onStorage<T>(work: () => Promise<T>): Promise<T> {
		try {
			return await work();
		} catch (error) {
			logger.error({ err: error }, "file storage failed");
			throw new AppError(
				"external_unavailable",
				"O armazenamento de arquivos não respondeu. Tente de novo em instantes.",
			);
		}
	}

	/** Copia para um arquivo temporário calculando tamanho e SHA-256, sem segurar o conteúdo na memória. */
	async function spool(source: Readable, path: string) {
		const hash = createHash("sha256");
		let size = 0;
		await pipeline(
			source,
			async function* (chunks: AsyncIterable<Buffer>) {
				for await (const chunk of chunks) {
					size += chunk.length;
					if (size > maxFileBytes) {
						throw tooLarge();
					}
					hash.update(chunk);
					yield chunk;
				}
			},
			createWriteStream(path, { flags: "wx", mode: 0o600 }),
		);
		if (size === 0)
			throw new AppError("invalid_input", "O arquivo está vazio.");
		return { size, sha256: hash.digest("hex") };
	}

	return {
		maxFileBytes,
		tooLarge,

		async list(
			ctx: RequestContext,
			filter: {
				caseId?: string;
				clientId?: string;
				page: number;
				pageSize: number;
			},
		) {
			assertHuman(ctx, "file.list");
			const where = and(
				isNull(files.deletedAt),
				filter.caseId ? eq(files.caseId, filter.caseId) : undefined,
				filter.clientId ? eq(files.clientId, filter.clientId) : undefined,
			);
			return run(ctx, async ({ tx }) => ({
				items: (
					await tx
						.select()
						.from(files)
						.where(where)
						.orderBy(desc(files.id))
						.limit(filter.pageSize)
						.offset((filter.page - 1) * filter.pageSize)
				).map(toView),
				total: await tx.$count(files, where),
				page: filter.page,
				pageSize: filter.pageSize,
			}));
		},

		async upload(
			ctx: RequestContext,
			data: {
				caseId: string | null;
				clientId: string | null;
				name: string;
				source: Readable;
			},
		): Promise<FileView> {
			assertHuman(ctx, "file.upload");
			const { userId } = ctx.actor;
			const storage = requireStorage();
			const { caseId, clientId } = data;
			if (!caseId && !clientId) {
				throw new AppError(
					"invalid_input",
					"Ligue o arquivo a um caso ou a um cliente.",
				);
			}
			await assertLinks(deps, ctx, {
				caseId,
				clientId,
				proceedingId: null,
				oabRegistrationId: null,
			});
			const name = safeFileName(data.name);
			const directory = await mkdtemp(join(tmpdir(), "rito-upload-"));
			try {
				const path = join(directory, "file");
				const { size, sha256 } = await spool(data.source, path);
				const file = await open(path);
				const mediaType = await detectFileType(file, size, name).finally(() =>
					file.close(),
				);
				const storageKey = newObjectKey(ctx.tenantId);
				await onStorage(() =>
					storage.put(storageKey, { path, size, mediaType }),
				);
				try {
					return await run(ctx, async ({ tx, audit }) => {
						const [row] = await tx
							.insert(files)
							.values({
								tenantId: ctx.tenantId,
								caseId,
								clientId,
								name,
								mediaType,
								sizeBytes: size,
								sha256,
								storageKey,
								uploadedByUserId: userId,
							})
							.returning();
						if (!row) throw new Error("file insert failed");
						await audit({
							action: "file.uploaded",
							entityType: "file",
							entityId: row.id,
							summary: "Arquivo anexado.",
						});
						return toView(row);
					});
				} catch (error) {
					// Sem o registro no banco ninguém acharia estes bytes de novo.
					await storage
						.delete(storageKey)
						.catch((cleanup) =>
							logger.error(
								{ err: cleanup, storageKey },
								"orphan file left in storage",
							),
						);
					throw error;
				}
			} finally {
				await rm(directory, { recursive: true, force: true });
			}
		},

		async download(ctx: RequestContext, id: string) {
			assertHuman(ctx, "file.download");
			const storage = requireStorage();
			const [row] = await run(ctx, ({ tx }) =>
				tx.select().from(files).where(isActive(id)),
			);
			if (!row) throw notFound("Arquivo");
			return {
				file: toView(row),
				content: await onStorage(() => storage.get(row.storageKey)),
			};
		},

		/** Some da tela na hora; os bytes ficam mais 30 dias, até `purgeDeleted`. */
		async remove(ctx: RequestContext, id: string) {
			assertHuman(ctx, "file.delete");
			const { userId } = ctx.actor;
			await run(ctx, async ({ tx, audit }) => {
				const rows = await tx
					.update(files)
					.set({ deletedAt: now(), deletedByUserId: userId })
					.where(isActive(id))
					.returning({ id: files.id });
				if (rows.length === 0) throw notFound("Arquivo");
				await audit({
					action: "file.deleted",
					entityType: "file",
					entityId: id,
					summary: "Arquivo excluído.",
				});
			});
		},

		/**
		 * Apaga os bytes do que foi excluído há mais de 30 dias. O registro fica, marcado com `purgedAt`. Se
		 * cair no meio, a próxima vez apaga de novo sem efeito e só então marca.
		 */
		async purgeDeleted(ctx: RequestContext): Promise<void> {
			assertNotAgent(ctx, "file.purge");
			const { storage } = input;
			if (!storage) {
				logger.warn("deleted files not purged: no storage configured");
				return;
			}
			const before = new Date(now().getTime() - KEEP_DELETED_MS);
			let failed = 0;
			let last: string | undefined;
			while (true) {
				const batch = await run(ctx, ({ tx }) =>
					tx
						.select({ id: files.id, storageKey: files.storageKey })
						.from(files)
						.where(
							and(
								isNull(files.purgedAt),
								lte(files.deletedAt, before),
								last ? gt(files.id, last) : undefined,
							),
						)
						.orderBy(asc(files.id))
						.limit(PURGE_BATCH),
				);
				for (const { id, storageKey } of batch) {
					last = id;
					try {
						await storage.delete(storageKey);
					} catch (error) {
						failed += 1;
						logger.error({ err: error, fileId: id }, "file purge failed");
						continue;
					}
					await run(ctx, async ({ tx, audit }) => {
						const marked = await tx
							.update(files)
							.set({ purgedAt: now() })
							.where(and(eq(files.id, id), isNull(files.purgedAt)))
							.returning({ id: files.id });
						if (marked.length === 0) return;
						await audit({
							action: "file.purged",
							entityType: "file",
							entityId: id,
							summary:
								"Conteúdo de arquivo excluído há mais de 30 dias foi apagado.",
						});
					});
				}
				if (batch.length < PURGE_BATCH) break;
			}
			if (failed > 0) {
				throw new Error(`${failed} arquivo(s) excluído(s) não foram apagados.`);
			}
		},
	};
}

const isActive = (id: string) => and(eq(files.id, id), isNull(files.deletedAt));

/** Só para mostrar e sugerir no download; nunca vira caminho. */
export function safeFileName(name: string): string {
	const base = name.split(/[\\/]/).at(-1) ?? "";
	const clean = stripControl(base)
		// Quebra de linha e caracteres que invertem a leitura ("gpj.exe" virando "exe.jpg").
		.replace(/[\s\u200b-\u200f\u202a-\u202e\u2066-\u2069]+/g, " ")
		.trim();
	const extension = /\.[a-z0-9]{1,8}$/i.exec(clean)?.[0] ?? "";
	const stem = clean.slice(0, clean.length - extension.length);
	return `${stem.slice(0, 180) || "arquivo"}${extension}`;
}

function toView(row: typeof files.$inferSelect): FileView {
	return {
		id: row.id,
		caseId: row.caseId,
		clientId: row.clientId,
		name: row.name,
		mediaType: row.mediaType,
		sizeBytes: row.sizeBytes,
		sha256: row.sha256,
		uploadedByUserId: row.uploadedByUserId,
		createdAt: row.createdAt.toISOString(),
	};
}
