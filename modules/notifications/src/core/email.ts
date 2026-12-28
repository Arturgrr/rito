import { paths } from "./links.ts";

export interface EmailSection {
	title?: string;
	lines: { text: string; path?: string }[];
}

export interface EmailContent {
	subject: string;
	text: string;
	html: string;
}

const ENTITIES: Record<string, string> = {
	"&": "&amp;",
	"<": "&lt;",
	">": "&gt;",
	'"': "&quot;",
	"'": "&#39;",
};
const escapeHtml = (value: string) =>
	value.replace(/[&<>"']/g, (char) => ENTITIES[char] ?? char);

export const absoluteUrl = (publicUrl: string, path: string) =>
	new URL(path, publicUrl).toString();

/** Corpo simples, sem imagem remota nem rastreio de leitura. */
export function renderEmail(input: {
	subject: string;
	sections: readonly EmailSection[];
	publicUrl: string;
}): EmailContent {
	const { sections, publicUrl } = input;
	const subject = input.subject.replace(/\s+/g, " ").trim();
	const settings = absoluteUrl(publicUrl, paths.preferences);
	const footer =
		"Por segurança, este e-mail não mostra nome, processo nem conteúdo. Abra o Rito para ver os detalhes.";

	const text = [
		...sections.map(({ title, lines }) =>
			[
				...(title ? [title.toUpperCase()] : []),
				...lines.map(
					(line) =>
						`- ${line.text}${line.path ? `\n  ${absoluteUrl(publicUrl, line.path)}` : ""}`,
				),
			].join("\n"),
		),
		`${footer}\nEscolher quais avisos receber: ${settings}`,
	].join("\n\n");

	const list = sections
		.map(({ title, lines }) => {
			const items = lines
				.map((line) => {
					const link = line.path
						? ` <a href="${escapeHtml(absoluteUrl(publicUrl, line.path))}">Abrir</a>`
						: "";
					return `<li style="margin:0 0 8px">${escapeHtml(line.text)}${link}</li>`;
				})
				.join("");
			const heading = title
				? `<h2 style="font-size:16px;margin:24px 0 8px">${escapeHtml(title)}</h2>`
				: "";
			return `${heading}<ul style="margin:0;padding-left:20px">${items}</ul>`;
		})
		.join("");
	const html = `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>${escapeHtml(subject)}</title></head><body style="font-family:Arial,sans-serif;font-size:15px;line-height:1.5;color:#1a1a1a;max-width:600px;margin:0 auto;padding:16px">${list}<p style="font-size:13px;color:#555;margin-top:32px">${escapeHtml(footer)}<br><a href="${escapeHtml(settings)}">Escolher quais avisos receber</a></p></body></html>`;
	return { subject, text, html };
}
