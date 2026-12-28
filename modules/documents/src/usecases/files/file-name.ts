import { stripControl } from "../documents/content.ts";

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
