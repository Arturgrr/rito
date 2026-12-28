import { ApiError } from "@/lib/api.ts";

/** Os mesmos limites da API (`modules/documents/src/core`). Conferir antes poupa um envio longo à toa. */
export const MAX_FILE_BYTES = 50 * 1024 * 1024;
const EXTENSIONS = [
	"pdf",
	"png",
	"jpg",
	"jpeg",
	"webp",
	"docx",
	"xlsx",
	"odt",
] as const;
export const ACCEPT = EXTENSIONS.map((extension) => `.${extension}`).join(",");

export function fileProblem(file: {
	name: string;
	size: number;
}): string | null {
	const extension = /\.([a-z0-9]+)$/i.exec(file.name)?.[1]?.toLowerCase();
	if (!EXTENSIONS.some((accepted) => accepted === extension)) {
		return "Tipo de arquivo não aceito. Envie PDF, imagem (PNG, JPG ou WebP), Word (.docx), Excel (.xlsx) ou ODT.";
	}
	if (file.size === 0) return "O arquivo está vazio.";
	if (file.size > MAX_FILE_BYTES) {
		return `O arquivo tem ${formatBytes(file.size)}. O limite é 50 MB.`;
	}
	return null;
}

export function formatBytes(bytes: number): string {
	const units = ["KB", "MB"] as const;
	let value = bytes / 1024;
	let unit = 0;
	while (value >= 1000 && unit < units.length - 1) {
		value /= 1024;
		unit += 1;
	}
	const digits = value < 10 ? 1 : 0;
	return `${Math.max(value, 0.1).toLocaleString("pt-BR", { maximumFractionDigits: digits })} ${units[unit]}`;
}

/** `XMLHttpRequest` porque o `fetch` ainda não informa quanto já foi enviado. */
export function uploadFile(input: {
	file: File;
	caseId: string | null;
	clientId: string | null;
	signal: AbortSignal;
	/** De 0 a 1. */
	onProgress: (fraction: number) => void;
}): Promise<void> {
	const { file, caseId, clientId, signal, onProgress } = input;
	const query = new URLSearchParams();
	if (caseId) query.set("caseId", caseId);
	if (clientId) query.set("clientId", clientId);
	const body = new FormData();
	body.append("file", file);
	return new Promise((resolve, reject) => {
		const request = new XMLHttpRequest();
		request.open("POST", `/api/v1/documents/files?${query}`);
		request.upload.onprogress = ({ loaded, total }) =>
			onProgress(total > 0 ? loaded / total : 0);
		request.onload = () =>
			request.status === 201
				? resolve()
				: reject(readError(request.responseText, request.status));
		request.onerror = () =>
			reject(
				new ApiError({
					code: "offline",
					message:
						"O envio foi interrompido. Confira sua internet e tente de novo.",
					status: 0,
				}),
			);
		request.onabort = () => reject(signal.reason);
		signal.addEventListener("abort", () => request.abort(), { once: true });
		request.send(body);
	});
}

function readError(text: string, status: number): ApiError {
	let body: unknown;
	try {
		body = JSON.parse(text);
	} catch {
		body = null;
	}
	const field = (name: "code" | "message") =>
		typeof body === "object" &&
		body !== null &&
		name in body &&
		typeof (body as Record<string, unknown>)[name] === "string"
			? String((body as Record<string, unknown>)[name])
			: null;
	return new ApiError({
		code: field("code") ?? "unreachable",
		message:
			field("message") ?? "O Rito não respondeu. Tente de novo em instantes.",
		status,
	});
}
