import type { FileHandle } from "node:fs/promises";
import { AppError } from "@rito/module-kit";

/**
 * Tipos aceitos como anexo. Formato que executa código (HTML, SVG, script, .doc antigo, macro) fica de
 * fora. A extensão precisa combinar com o conteúdo: `contrato.pdf` que é um programa é recusado.
 */
const TYPES = [
	{ mediaType: "application/pdf", extensions: ["pdf"] },
	{ mediaType: "image/png", extensions: ["png"] },
	{ mediaType: "image/jpeg", extensions: ["jpg", "jpeg"] },
	{ mediaType: "image/webp", extensions: ["webp"] },
	{
		mediaType:
			"application/vnd.openxmlformats-officedocument.wordprocessingml.document",
		extensions: ["docx"],
	},
	{
		mediaType:
			"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
		extensions: ["xlsx"],
	},
	{
		mediaType: "application/vnd.oasis.opendocument.text",
		extensions: ["odt"],
	},
] as const;

const ZIP_ENTRY = Buffer.from("PK\x03\x04", "latin1");
const ZIP_END = Buffer.from("PK\x05\x06", "latin1");
const ZIP_CENTRAL = 0x02014b50;
/** O índice de um .docx real tem poucos KB. */
const MAX_ZIP_INDEX = 2 * 1024 * 1024;

export async function detectFileType(
	file: FileHandle,
	size: number,
	name: string,
): Promise<string> {
	const extension = /\.([a-z0-9]{1,8})$/i.exec(name)?.[1]?.toLowerCase();
	const expected = TYPES.find((type) =>
		type.extensions.some((candidate) => candidate === extension),
	);
	if (!expected) {
		throw new AppError(
			"invalid_input",
			"Tipo de arquivo não aceito. Envie PDF, imagem (PNG, JPG, WebP), DOCX, XLSX ou ODT.",
		);
	}
	const actual = await readType(file, size);
	if (actual !== expected.mediaType) {
		throw new AppError(
			"invalid_input",
			"O conteúdo do arquivo não corresponde à extensão do nome.",
		);
	}
	return actual;
}

async function readType(
	file: FileHandle,
	size: number,
): Promise<string | null> {
	const head = await readAt(file, 0, Math.min(size, 16));
	const starts = (bytes: string, at = 0) =>
		head.toString("latin1", at, at + bytes.length) === bytes;
	if (starts("%PDF-")) return "application/pdf";
	if (starts("\x89PNG\r\n\x1a\n")) return "image/png";
	if (starts("\xff\xd8\xff")) return "image/jpeg";
	if (starts("RIFF") && starts("WEBP", 8)) return "image/webp";
	if (!head.subarray(0, 4).equals(ZIP_ENTRY)) return null;

	const names = await zipEntryNames(file, size);
	if ([...names].some((name) => /vbaproject\.bin$/i.test(name))) return null;
	if (names.has("[Content_Types].xml")) {
		if (names.has("word/document.xml")) {
			return "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
		}
		if (names.has("xl/workbook.xml")) {
			return "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
		}
		return null;
	}
	// O ODT começa com um arquivo "mimetype" sem compressão, então o tipo está em posição fixa.
	const mimetype = "mimetypeapplication/vnd.oasis.opendocument.text";
	const opening = await readAt(file, 30, Math.min(size - 30, 60));
	return names.has("content.xml") &&
		opening.toString("latin1", 0, mimetype.length) === mimetype &&
		// Modelo e outras variações continuam o mesmo prefixo com "-".
		opening.toString("latin1", mimetype.length, mimetype.length + 1) !== "-"
		? "application/vnd.oasis.opendocument.text"
		: null;
}

/** Lê só o índice do ZIP, no fim do arquivo. Nada é descompactado, então "bomba" de ZIP não tem efeito. */
async function zipEntryNames(
	file: FileHandle,
	size: number,
): Promise<Set<string>> {
	const names = new Set<string>();
	const tailSize = Math.min(size, 65_557);
	const tail = await readAt(file, size - tailSize, tailSize);
	const end = tail.lastIndexOf(ZIP_END);
	if (end < 0 || end + 22 > tail.length) return names;
	const indexSize = tail.readUInt32LE(end + 12);
	const indexStart = tail.readUInt32LE(end + 16);
	if (indexSize > MAX_ZIP_INDEX || indexStart + indexSize > size) return names;
	const index = await readAt(file, indexStart, indexSize);
	let at = 0;
	while (at + 46 <= index.length && index.readUInt32LE(at) === ZIP_CENTRAL) {
		const nameLength = index.readUInt16LE(at + 28);
		names.add(index.toString("utf8", at + 46, at + 46 + nameLength));
		at +=
			46 +
			nameLength +
			index.readUInt16LE(at + 30) +
			index.readUInt16LE(at + 32);
	}
	return names;
}

async function readAt(
	file: FileHandle,
	position: number,
	length: number,
): Promise<Buffer> {
	const buffer = Buffer.alloc(Math.max(length, 0));
	if (buffer.length === 0) return buffer;
	const { bytesRead } = await file.read(buffer, 0, buffer.length, position);
	return buffer.subarray(0, bytesRead);
}
