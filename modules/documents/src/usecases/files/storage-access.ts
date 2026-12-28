import { AppError, type Logger } from "@rito/module-kit";
import type { FileStorage } from "../../providers/storage-provider.ts";

export function requireStorage(storage: FileStorage | null): FileStorage {
	if (storage) return storage;
	throw new AppError(
		"external_unavailable",
		"O armazenamento de arquivos ainda não foi configurado no servidor.",
	);
}

export async function onStorage<T>(
	logger: Logger,
	work: () => Promise<T>,
): Promise<T> {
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
