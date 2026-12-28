import type { Movement } from "@rito/contracts";
import { CircuitBreaker, retry } from "@rito/module-kit";
import { z } from "zod";
import {
	isOutage,
	SourceError,
	SourcePaused,
} from "../usecases/court-sync/source-error.ts";
import {
	type ItemToCheck,
	unreadableItem,
} from "../usecases/court-sync/unreadable.ts";
import { hashOf } from "../usecases/notices/content-hash.ts";
import { storable } from "../usecases/notices/plain-text.ts";
import type { Clock } from "./clock-provider.ts";
import { RequestSpacer, retryAfterMs } from "./request-spacer-provider.ts";

const HOST = "https://api-publica.datajud.cnj.jus.br";
const INTERVAL_MS = 1_500;
const TIMEOUT_MS = 60_000;
const MAX_PAUSE_MS = 120_000;

const searchResponse = z.object({
	timed_out: z.boolean(),
	_shards: z.object({ failed: z.number().int() }),
	hits: z.object({ hits: z.array(z.object({ _source: z.unknown() })) }),
});

const named = z
	.object({ nome: z.string() })
	.transform(({ nome }) => storable(nome))
	.nullable()
	.catch(null)
	.default(null);

/** Um registro por grau (1º grau, 2º grau, juizado...). */
const degreeRecord = z.object({
	numeroProcesso: z.string(),
	grau: z.string().nullable().catch(null).default(null),
	classe: named,
	orgaoJulgador: named,
	nivelSigilo: z.number().int().nullable().catch(null).default(null),
	dataHoraUltimaAtualizacao: z.string().nullable().catch(null).default(null),
	movimentos: z.array(z.unknown()).default([]),
});

const rawMovement = z.object({
	codigo: z.number().int().nullable().catch(null).default(null),
	nome: z.string().min(1),
	dataHora: z.string(),
	complementosTabelados: z
		.array(z.object({ nome: z.string(), descricao: z.string().optional() }))
		.catch([])
		.default([]),
	orgaoJulgador: named,
});

export interface DatajudResult {
	found: boolean;
	/** Parte do DataJud não respondeu: o que veio vale, mas pode faltar. */
	partial: boolean;
	className: string | null;
	court: string | null;
	secrecyLevel: number | null;
	sourceUpdatedAt: Date | null;
	movements: Movement[];
	unreadable: ItemToCheck[];
}

/**
 * O DataJud mistura `2026-06-08T14:55:23.378000Z`, `20181029000000` e data sem fuso. Meia-noite exata em UTC é
 * data sem hora: lida como UTC, cairia no dia anterior.
 */
export function readDatajudDate(value: string): Date | null {
	const compact = /^(\d{4})(\d{2})(\d{2})(?:(\d{2})(\d{2})(\d{2}))?$/.exec(
		value,
	);
	const iso = compact
		? `${compact[1]}-${compact[2]}-${compact[3]}T${compact[4] ?? "00"}:${compact[5] ?? "00"}:${compact[6] ?? "00"}`
		: value.replace(/(\.\d{3})\d+/, "$1");
	const midnight = /T00:00:00(\.0+)?Z$/.test(iso);
	const hasZone = /(Z|[+-]\d{2}:?\d{2})$/.test(iso) && iso.includes("T");
	const local = midnight ? iso.slice(0, 19) : iso;
	const date = new Date(
		midnight || !hasZone
			? `${local.includes("T") ? local : `${local}T00:00:00`}-03:00`
			: iso,
	);
	const year = date.getUTCFullYear();
	return year >= 1900 && year <= 2100 ? date : null;
}

export class DatajudProvider {
	readonly #fetch: typeof fetch;
	readonly #clock: Clock;
	readonly #apiKey: string;
	readonly #spacer: RequestSpacer;
	readonly #breaker: CircuitBreaker;

	constructor(deps: { fetch: typeof fetch; clock: Clock; apiKey: string }) {
		this.#fetch = deps.fetch;
		this.#clock = deps.clock;
		this.#apiKey = deps.apiKey;
		this.#spacer = new RequestSpacer({
			clock: deps.clock,
			intervalMs: INTERVAL_MS,
			maxPauseMs: MAX_PAUSE_MS,
		});
		this.#breaker = new CircuitBreaker({
			service: "O DataJud",
			cooldownMs: 10 * 60_000,
			isOutage,
			now: () => deps.clock.now().getTime(),
		});
	}

	get available(): boolean {
		return !this.#breaker.isOpen;
	}

	async find(index: string, cnj: string): Promise<DatajudResult> {
		if (this.#breaker.isOpen) {
			throw new SourcePaused("O DataJud está fora do ar no momento.");
		}
		return this.#breaker.run(() =>
			retry(() => this.#spacer.run(() => this.#request(index, cnj)), {
				attempts: 3,
				baseDelayMs: 0,
				shouldRetry: (error) => error instanceof SourceError && error.retryable,
			}),
		);
	}

	async #request(index: string, cnj: string): Promise<DatajudResult> {
		let response: Response;
		let body: string;
		try {
			response = await this.#fetch(`${HOST}/api_publica_${index}/_search`, {
				method: "POST",
				headers: {
					authorization: `APIKey ${this.#apiKey}`,
					"content-type": "application/json",
				},
				body: JSON.stringify({
					query: { match: { numeroProcesso: cnj } },
					size: 50,
				}),
				signal: AbortSignal.timeout(TIMEOUT_MS),
			});
			body = await response.text();
		} catch {
			// Sem `cause`: o erro do cliente HTTP pode carregar o pedido, e nele vai a chave.
			this.#spacer.pause(5_000);
			throw new SourceError("O DataJud não respondeu.", {
				retryable: true,
				outage: true,
			});
		}
		if (response.status === 401 || response.status === 403) {
			throw new SourceError(
				"O DataJud recusou a chave de acesso. Peça a quem cuida do servidor para trocar a chave.",
				{ cause: new Error("DATAJUD_API_KEY refused") },
			);
		}
		if (response.status === 429) {
			const pause =
				retryAfterMs(response.headers.get("retry-after"), this.#clock.now()) ??
				30_000;
			this.#spacer.pause(pause);
			throw new SourceError(
				"O DataJud pediu para esperar (limite de consultas).",
				{ retryable: pause <= MAX_PAUSE_MS, outage: true },
			);
		}
		if (!response.ok) {
			const serverFault = response.status >= 500;
			if (serverFault) this.#spacer.pause(5_000);
			throw new SourceError("O DataJud está fora do ar ou com problema.", {
				retryable: serverFault,
				outage: serverFault,
				httpStatus: response.status,
			});
		}
		return readResult(body, cnj);
	}
}

function readResult(body: string, cnj: string): DatajudResult {
	const changed = "O DataJud respondeu num formato que o Rito não reconhece.";
	let json: unknown;
	try {
		json = JSON.parse(body);
	} catch {
		throw new SourceError(changed, { retryable: true });
	}
	const parsed = searchResponse.safeParse(json);
	if (!parsed.success) throw new SourceError(changed);
	const partial = parsed.data.timed_out || parsed.data._shards.failed > 0;
	const { hits } = parsed.data.hits;
	if (hits.length === 0 && partial) {
		throw new SourceError(
			"O DataJud respondeu incompleto: não dá para saber se há dados.",
			{ retryable: true },
		);
	}
	const records = hits.map(({ _source }) => degreeRecord.safeParse(_source));
	const readable = records.flatMap((record) =>
		record.success && record.data.numeroProcesso.replace(/\D/g, "") === cnj
			? [record.data]
			: [],
	);
	if (records.some((record) => !record.success)) {
		throw new SourceError(changed);
	}
	const byUpdate = readable
		.map((record) => ({
			record,
			at:
				readDatajudDate(record.dataHoraUltimaAtualizacao ?? "")?.getTime() ?? 0,
		}))
		.sort((a, b) => b.at - a.at);
	const latest = byUpdate[0];

	const movements = new Map<string, Movement>();
	const unreadable: ItemToCheck[] = [];
	for (const record of readable) {
		for (const raw of record.movimentos) {
			const movement = readMovement(raw, record.grau);
			if (movement) {
				movements.set(movement.externalId, movement);
				continue;
			}
			unreadable.push(
				unreadableItem(
					raw,
					"andamento sem nome ou com data ilegível",
					hashOf(cnj, JSON.stringify(raw)),
				),
			);
		}
	}
	return {
		found: readable.length > 0,
		partial,
		className: latest?.record.classe ?? null,
		court: latest?.record.orgaoJulgador ?? null,
		secrecyLevel: readable.reduce<number | null>(
			(highest, { nivelSigilo }) =>
				nivelSigilo === null ? highest : Math.max(highest ?? 0, nivelSigilo),
			null,
		),
		sourceUpdatedAt: latest?.at ? new Date(latest.at) : null,
		movements: [...movements.values()].sort((a, b) =>
			a.occurredAt.localeCompare(b.occurredAt),
		),
		unreadable,
	};
}

function readMovement(raw: unknown, degree: string | null): Movement | null {
	const parsed = rawMovement.safeParse(raw);
	if (!parsed.success) return null;
	const { codigo, nome, dataHora, complementosTabelados, orgaoJulgador } =
		parsed.data;
	const at = readDatajudDate(dataHora);
	if (!at) return null;
	const occurredAt = at.toISOString();
	const complements = complementosTabelados.map(({ nome: value, descricao }) =>
		descricao ? `${descricao.replaceAll("_", " ")}: ${value}` : value,
	);
	const detail = [degree, orgaoJulgador, ...complements]
		.filter((part) => part !== null)
		.join(" · ");
	return {
		// O DataJud não dá identificador ao andamento; o conteúdo faz esse papel.
		externalId: hashOf(
			degree,
			occurredAt,
			String(codigo),
			nome,
			...complements,
		),
		occurredAt,
		code: codigo,
		title: storable(nome).slice(0, 500),
		detail: storable(detail).slice(0, 20_000) || null,
	};
}
