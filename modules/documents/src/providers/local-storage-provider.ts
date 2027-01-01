import { constants, createReadStream, createWriteStream } from "node:fs";
import { access, mkdir, open, rename, rm } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { pipeline } from "node:stream/promises";
import { assertObjectKey, type FileStorage } from "./storage-provider.ts";

/** Pasta do servidor. Em produção ela precisa ser um volume persistente com cópia de segurança. */
export function createLocalStorage(directory: string): FileStorage {
	const root = resolve(directory);
	const pathOf = (key: string) => join(root, assertObjectKey(key));
	return {
		async put(key, object) {
			const path = pathOf(key);
			const partial = `${path}.partial`;
			await mkdir(dirname(path), { recursive: true, mode: 0o700 });
			try {
				await pipeline(
					createReadStream(object.path),
					createWriteStream(partial, { flags: "wx", mode: 0o600, flush: true }),
				);
				await rename(partial, path);
			} catch (error) {
				await rm(partial, { force: true });
				throw error;
			}
		},
		async get(key) {
			const file = await open(
				pathOf(key),
				constants.O_RDONLY | constants.O_NOFOLLOW,
			);
			return file.createReadStream();
		},
		async delete(key) {
			await rm(pathOf(key), { force: true });
		},
		async check() {
			await mkdir(root, { recursive: true, mode: 0o700 });
			await access(root, constants.R_OK | constants.W_OK);
		},
	};
}
