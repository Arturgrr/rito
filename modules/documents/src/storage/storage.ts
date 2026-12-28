import type { Readable } from "node:stream";

export interface StoredObject {
	/** Arquivo temporário já conferido, no disco do servidor. */
	path: string;
	size: number;
	mediaType: string;
}

/** Onde ficam os bytes dos anexos. A chave vem sempre de `newObjectKey`, nunca do nome do arquivo. */
export interface FileStorage {
	put(key: string, object: StoredObject): Promise<void>;
	/** Rejeita se o objeto não existir. */
	get(key: string): Promise<Readable>;
	delete(key: string): Promise<void>;
	/** Lança se o armazenamento não responde. */
	check(): Promise<void>;
}

const UUID = "[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}";
const OBJECT_KEY = new RegExp(`^${UUID}/${UUID}$`);

export function newObjectKey(tenantId: string): string {
	return assertObjectKey(`${tenantId}/${crypto.randomUUID()}`);
}

/** Segunda barreira: mesmo uma chave adulterada no banco não aponta para fora da pasta. */
export function assertObjectKey(key: string): string {
	if (!OBJECT_KEY.test(key)) throw new Error("Chave de arquivo inválida.");
	return key;
}
