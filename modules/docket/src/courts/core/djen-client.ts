import {
	CircuitBreaker,
	type CivilDate,
	civilDate,
	retry,
} from "@rito/module-kit";
import { z } from "zod";
import type { NoticeLawyer, Recipient } from "../../database/schema/index.ts";
import type { Clock } from "./clock.ts";
import { toCourtCode } from "./court-codes.ts";
import { normalized, storable, toPlainText } from "./plain-text.ts";
import { RequestSpacer, retryAfterMs } from "./request-spacer.ts";
import { isOutage, SourceError, SourcePaused } from "./source-error.ts";
import { hashOf, type ItemToCheck, unreadableItem } from "./unreadable.ts";

const ENDPOINT = "https://comunicaapi.pje.jus.br/api/v1/comunicacao";
export const DJEN_PAGE_SIZE = 100;
/** O limite do DJEN é de 20 consultas por janela; assim ficamos perto de 17 por minuto. */
export const DJEN_INTERVAL_MS = 3_500;
const DEFAULT_RETRY_AFTER_MS = 60_000;
const MAX_PAUSE_MS = 120_000;
const TIMEOUT_MS = 30_000;

export type DjenFilter =
	{ oabNumber: string; oabState: string } | { cnjNumber: string };

export interface CourtCommunication {
	externalId: string;
	certificateHash: string | null;
	number: number | null;
	courtCode: string;
	cnjNumber: string | null;
	rawNumber: string | null;
	availableOn: CivilDate;
	kind: string;
	documentType: string | null;
	className: string | null;
	medium: string | null;
	court: string | null;
	text: string;
	link: string | null;
	recipients: Recipient[];
	lawyers: NoticeLawyer[];
	contentHash: string;
	rawHash: string;
	secret: boolean;
	cancelled: boolean;
	cancelledOn: CivilDate | null;
	cancelReason: string | null;
}

export interface DjenPage {
	items: CourtCommunication[];
	unreadable: ItemToCheck[];
	/** Registros recebidos, legíveis ou não. */
	received: number;
	/**
	 * Não é o total confiável: medido ao vivo, já veio igual ao tamanho da página e já veio 10000 com 100
	 * registros. Só serve de alarme quando promete mais do que chegou, abaixo desse teto.
	 */
	count: number;
	/** Nada do que veio é legível: mudou o formato, e não um registro ou outro. */
	formatChanged: boolean;
}

export const FORMAT_CHANGED =
	"O DJEN respondeu num formato que o Rito não reconhece.";

const envelope = z.object({
	status: z.literal("success"),
	count: z.number().int().min(0),
	items: z.array(z.unknown()),
});

/** Campo que ajuda mas não pode derrubar a publicação se vier estranho. */
const optionalText = z
	.union([z.string(), z.number()])
	.transform((value) => storable(String(value)).trim() || null)
	.nullable()
	.catch(null)
	.default(null);

/** O essencial é estrito: sem identificador, data, tribunal ou texto não dá para confiar no registro. */
const rawItem = z.object({
	id: z.union([z.number().int().positive(), z.string().regex(/^\d+$/)]),
	data_disponibilizacao: z
		.string()
		.transform((value) => value.slice(0, 10))
		.pipe(civilDate),
	siglaTribunal: z.string().min(2),
	numero_processo: z.string().nullable(),
	texto: z.string().nullable(),
	ativo: z.boolean(),
	tipoComunicacao: optionalText,
	tipoDocumento: optionalText,
	nomeOrgao: optionalText,
	nomeClasse: optionalText,
	meiocompleto: optionalText,
	hash: optionalText,
	link: optionalText,
	numeroComunicacao: z.number().int().nullable().catch(null).default(null),
	data_cancelamento: optionalText,
	motivo_cancelamento: optionalText,
	destinatarios: z
		.array(z.object({ nome: z.string(), polo: optionalText }))
		.catch([])
		.default([]),
	destinatarioadvogados: z
		.array(
			z.object({
				advogado: z.object({
					nome: z.string(),
					numero_oab: optionalText,
					uf_oab: optionalText,
				}),
			}),
		)
		.catch([])
		.default([]),
});

const SECRET = /segredo de justica|tramita em sigilo|processo sigiloso/;

export const contentHashOf = (text: string) => hashOf(normalized(text));

/**
 * O DJEN não tem campo para isso. O tribunal troca o nome da parte por "Segredo de Justiça" ou "SIGILO"; no
 * texto, "sigilo" sozinho não basta ("quebra de sigilo bancário").
 */
export const isSecret = (text: string, partyNames: readonly string[] = []) =>
	SECRET.test(normalized(text)) ||
	partyNames.some((name) => /segredo|sigilo/.test(normalized(name)));

export function readItem(raw: unknown): CourtCommunication | ItemToCheck {
	const parsed = rawItem.safeParse(raw);
	if (!parsed.success) {
		const fields = parsed.error.issues.map((issue) => issue.path.join("."));
		return unreadable(
			raw,
			`campo inesperado: ${[...new Set(fields)].join(", ")}`,
		);
	}
	const item = parsed.data;
	const digits = item.numero_processo?.replace(/\D/g, "") ?? "";
	const cnjNumber = digits.length === 20 ? digits : null;
	const courtCode = toCourtCode(item.siglaTribunal, cnjNumber);
	if (!courtCode) return unreadable(raw, "tribunal não reconhecido");
	const text = toPlainText(item.texto ?? "");
	const recipients = item.destinatarios.map(({ nome, polo }) => ({
		name: storable(nome),
		side: polo,
	}));
	return {
		externalId: String(item.id),
		certificateHash: item.hash,
		number: item.numeroComunicacao,
		courtCode,
		cnjNumber,
		rawNumber: optionalText.parse(item.numero_processo),
		availableOn: item.data_disponibilizacao,
		kind: item.tipoComunicacao ?? "Comunicação",
		documentType: item.tipoDocumento,
		className: item.nomeClasse,
		medium: item.meiocompleto,
		court: item.nomeOrgao,
		text,
		link: safeLink(item.link),
		recipients,
		lawyers: item.destinatarioadvogados.map(({ advogado }) => ({
			name: storable(advogado.nome),
			oabNumber: advogado.numero_oab,
			oabState: advogado.uf_oab,
		})),
		contentHash: contentHashOf(text),
		rawHash: hashOf(
			item.data_disponibilizacao,
			item.numero_processo,
			item.tipoComunicacao,
			item.texto,
		),
		secret: isSecret(
			text,
			recipients.map(({ name }) => name),
		),
		cancelled: !item.ativo || item.data_cancelamento !== null,
		cancelledOn:
			civilDate.safeParse(item.data_cancelamento?.slice(0, 10)).data ?? null,
		cancelReason: item.motivo_cancelamento,
	};
}

export function safeLink(link: string | null): string | null {
	return link && /^https?:\/\//i.test(link) && URL.canParse(link) ? link : null;
}

function unreadable(raw: unknown, reason: string): ItemToCheck {
	const id = z
		.object({ id: z.union([z.number(), z.string().min(1).max(100)]) })
		.safeParse(raw);
	return unreadableItem(raw, reason, id.success ? String(id.data.id) : null);
}

export type DjenClient = ReturnType<typeof createDjenClient>;

/** Só consulta. O DJEN público não tem operação que registre ciência, e nenhuma pode ser acrescentada aqui. */
export function createDjenClient(input: { fetch: typeof fetch; clock: Clock }) {
	const { clock } = input;
	const spacer = new RequestSpacer({
		clock,
		intervalMs: DJEN_INTERVAL_MS,
		maxPauseMs: MAX_PAUSE_MS,
	});
	/** Quedas em período que já se sabia ruim: não provam que o DJEN caiu para os outros. */
	const expected = new WeakSet<object>();
	let recovering = false;
	const breaker = new CircuitBreaker({
		service: "O DJEN",
		cooldownMs: 5 * 60_000,
		isOutage: (error) =>
			error instanceof SourceError && isOutage(error) && !expected.has(error),
		now: () => clock.now().getTime(),
	});

	async function request(url: string): Promise<DjenPage> {
		let response: Response;
		let body: string;
		try {
			response = await input.fetch(url, {
				headers: { accept: "application/json" },
				signal: AbortSignal.timeout(TIMEOUT_MS),
			});
			body = await response.text();
		} catch (cause) {
			spacer.pause(10_000);
			throw new SourceError("O DJEN não respondeu.", {
				retryable: true,
				outage: true,
				cause,
			});
		}
		if (response.status === 429) {
			const pause =
				retryAfterMs(response.headers.get("retry-after"), clock.now()) ??
				DEFAULT_RETRY_AFTER_MS;
			spacer.pause(pause);
			throw new SourceError(
				"O DJEN pediu para esperar (limite de consultas).",
				{ retryable: pause <= MAX_PAUSE_MS, outage: true },
			);
		}
		if (!response.ok) {
			const serverFault = response.status >= 500;
			if (serverFault) spacer.pause(10_000);
			throw new SourceError("O DJEN está fora do ar ou com problema.", {
				retryable: serverFault,
				outage: serverFault,
				httpStatus: response.status,
			});
		}
		return readPage(body);
	}

	return {
		get available() {
			return !breaker.isOpen;
		},
		/** A última resposta foi de queda: a próxima consulta decide se o disjuntor abre de novo. */
		get recovering() {
			return recovering;
		},
		page(
			filter: DjenFilter,
			/** `suspect`: já se espera que falhe. Tenta uma vez só, e a queda não conta para o disjuntor. */
			window: { from: CivilDate; to: CivilDate; suspect?: boolean },
			page: number,
		): Promise<DjenPage> {
			if (breaker.isOpen) {
				return Promise.reject(
					new SourcePaused("O DJEN está fora do ar no momento."),
				);
			}
			const query = new URLSearchParams({
				...("cnjNumber" in filter
					? { numeroProcesso: filter.cnjNumber }
					: { numeroOab: filter.oabNumber, ufOab: filter.oabState }),
				dataDisponibilizacaoInicio: window.from,
				dataDisponibilizacaoFim: window.to,
				pagina: String(page),
				itensPorPagina: String(DJEN_PAGE_SIZE),
			});
			return breaker.run(async () => {
				try {
					const result = await retry(
						() => spacer.run(() => request(`${ENDPOINT}?${query}`)),
						{
							attempts: window.suspect ? 1 : 3,
							// A espera entre tentativas é a da fila, que vale para todas as chamadas.
							baseDelayMs: 0,
							shouldRetry: (error) =>
								error instanceof SourceError && error.retryable,
						},
					);
					recovering = false;
					return result;
				} catch (error) {
					if (error instanceof SourceError && isOutage(error)) {
						if (window.suspect) expected.add(error);
						else recovering = true;
					}
					throw error;
				}
			});
		},
	};
}

function readPage(body: string): DjenPage {
	let json: unknown;
	try {
		json = JSON.parse(body);
	} catch (cause) {
		throw new SourceError(FORMAT_CHANGED, { retryable: true, cause });
	}
	const parsed = envelope.safeParse(json);
	if (!parsed.success) {
		throw new SourceError(FORMAT_CHANGED, { cause: parsed.error });
	}
	const page: DjenPage = {
		items: [],
		unreadable: [],
		received: parsed.data.items.length,
		count: parsed.data.count,
		formatChanged: false,
	};
	for (const raw of parsed.data.items) {
		const item = readItem(raw);
		if ("raw" in item) page.unreadable.push(item);
		else page.items.push(item);
	}
	// Um ou outro registro estranho é problema do registro; todos estranhos é o formato que mudou.
	page.formatChanged = page.received >= 3 && page.items.length === 0;
	return page;
}
