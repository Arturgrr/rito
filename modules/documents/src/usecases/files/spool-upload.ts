import { createHash } from "node:crypto";
import { createWriteStream } from "node:fs";
import type { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { AppError } from "@rito/module-kit";

export const MAX_FILE_BYTES = 50 * 1024 * 1024;

export const fileTooLarge = (maxFileBytes: number) =>
	new AppError(
		"invalid_input",
		`O arquivo passa do limite de ${Math.floor(maxFileBytes / 1024 / 1024)} MB.`,
	);

/** Copia para um arquivo temporário calculando tamanho e SHA-256, sem segurar o conteúdo na memória. */
export async function spoolUpload(
	source: Readable,
	path: string,
	maxFileBytes: number,
) {
	const hash = createHash("sha256");
	let size = 0;
	await pipeline(
		source,
		async function* (chunks: AsyncIterable<Buffer>) {
			for await (const chunk of chunks) {
				size += chunk.length;
				if (size > maxFileBytes) {
					throw fileTooLarge(maxFileBytes);
				}
				hash.update(chunk);
				yield chunk;
			}
		},
		createWriteStream(path, { flags: "wx", mode: 0o600 }),
	);
	if (size === 0) throw new AppError("invalid_input", "O arquivo está vazio.");
	return { size, sha256: hash.digest("hex") };
}
