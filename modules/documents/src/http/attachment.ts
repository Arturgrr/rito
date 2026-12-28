import type { FastifyReply } from "fastify";
import { safeFileName } from "../usecases/files/file-name.ts";

/** Sempre baixa, nunca abre dentro do Rito: arquivo de terceiro não roda na origem do sistema. */
export function sendAsAttachment(
	reply: FastifyReply,
	fileName: string,
	mediaType: string,
	size: number,
) {
	const name = safeFileName(fileName);
	const ascii = name
		.normalize("NFD")
		.replace(/[^\x20-\x7e]/g, "")
		.replace(/["\\%]/g, "_");
	const encoded = encodeURIComponent(name).replace(
		/['()*]/g,
		(char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`,
	);
	reply
		.header("content-type", mediaType)
		.header("content-length", size)
		.header(
			"content-disposition",
			`attachment; filename="${ascii}"; filename*=UTF-8''${encoded}`,
		)
		.header("x-content-type-options", "nosniff")
		.header("content-security-policy", "default-src 'none'; sandbox")
		.header("cache-control", "private, no-store");
}
