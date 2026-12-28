import { z } from "zod";
import { FIELD_LABELS } from "../usecases/documents/fields.ts";

/** Menor que o limite da pessoa: cabe uma petição longa e evita texto sem fim. */
export const agentContent = z.string().min(1).max(200_000);

export const CONTENT_FORMAT = `Formato do texto: "# ", "## " e "### " para títulos; **negrito**, *itálico*, __sublinhado__; "> " para citação longa; "- ", "1. " ou "a) " para itens; "[centro] ", "[direita] " ou "[esquerda] " no começo do parágrafo para alinhar; "---" para quebra de página. HTML, link, imagem e tabela não funcionam. Para dado da parte, do processo ou de quem assina, NÃO escreva o valor: use os campos ${Object.keys(
	FIELD_LABELS,
)
	.map((field) => `{{${field}}}`)
	.join(", ")}. O Rito preenche quando a pessoa abre.`;
