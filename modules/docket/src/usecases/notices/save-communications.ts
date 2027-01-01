import type { UnitOfWork } from "@rito/db";
import type { RequestContext } from "@rito/module-kit";
import type { Clock } from "../../providers/clock-provider.ts";
import type { CourtCommunication } from "../../providers/djen-provider.ts";
import {
	type NoticeCommunicationRecord,
	NoticeCommunicationRepository,
} from "../../repositories/notice-communication-repository.ts";
import { NoticeRepository } from "../../repositories/notice-repository.ts";
import { changeCommunication } from "./change-communication.ts";
import {
	communicationOf,
	createNotice,
	type NoticeOrigin,
	type PreparedCommunication,
	publishChange,
	recordCourtChange,
} from "./notice-records.ts";

const SECRET_COPY =
	"chegou outra cópia desta publicação, com sinal de segredo de justiça.";
const COPY_RECEIVED =
	"chegou outra cópia desta publicação depois de ela ter sido tratada, talvez para outra parte.";

/** Grava dentro da transação de quem chama. Devolve quantas publicações novas apareceram. */
export async function saveCommunications(
	ctx: RequestContext,
	uow: UnitOfWork,
	origin: NoticeOrigin,
	prepared: readonly PreparedCommunication[],
	clock: Clock,
): Promise<number> {
	if (prepared.length === 0) return 0;
	// A mesma comunicação pode chegar por duas consultas simultâneas.
	await new NoticeRepository(uow.tx).lockOffice(ctx.tenantId);
	// Lidas depois da trava: outra consulta pode ter gravado enquanto esta preparava.
	const rows = await new NoticeCommunicationRepository(
		uow.tx,
	).findByExternalIds(
		origin,
		prepared.map(({ item }) => item.externalId),
	);
	const known = new Map(rows.map((row) => [row.externalId, row]));
	let added = 0;
	for (const entry of prepared) {
		const outcome = await saveOne(
			ctx,
			uow,
			origin,
			entry,
			known.get(entry.item.externalId),
			clock.now(),
		);
		if (outcome === "added") added += 1;
	}
	return added;
}

async function saveOne(
	ctx: RequestContext,
	uow: UnitOfWork,
	origin: NoticeOrigin,
	entry: PreparedCommunication,
	known: NoticeCommunicationRecord | undefined,
	now: Date,
): Promise<"added" | "merged" | "changed" | "unchanged"> {
	const { item } = entry;
	if (known) {
		if (known.rawHash === item.rawHash && known.cancelled === item.cancelled) {
			return "unchanged";
		}
		return changeCommunication(ctx, uow, origin, entry, known, now);
	}
	const copyOf = await findCopy(uow, item);
	const noticeId = copyOf ?? (await createNotice(ctx, uow, origin, entry, now));
	await new NoticeCommunicationRepository(uow.tx).create({
		...communicationOf(item),
		tenantId: ctx.tenantId,
		noticeId,
		source: origin,
		externalId: item.externalId,
	});
	if (!copyOf) return "added";
	await receiveCopy(ctx, uow, copyOf, item.secret);
	return "merged";
}

/**
 * Cópia: o mesmo ato, no mesmo dia, com texto, órgão, documento e link iguais (uma por parte
 * intimada). Texto genérico ("Vista às partes") com qualquer diferença nisso é outro ato, e link vazio é
 * diferente de link preenchido. Texto igual em outro dia é republicação e vira publicação nova.
 * Sem número de processo não dá para afirmar nada.
 */
async function findCopy({ tx }: UnitOfWork, item: CourtCommunication) {
	if (!item.cnjNumber || !item.text || item.cancelled) return undefined;
	return new NoticeRepository(tx).findCopyOf({
		...item,
		cnjNumber: item.cnjNumber,
	});
}

/** Avisa os outros módulos do que uma cópia muda na publicação que já existia. */
async function receiveCopy(
	ctx: RequestContext,
	uow: UnitOfWork,
	noticeId: string,
	secret: boolean,
): Promise<void> {
	const notices = new NoticeRepository(uow.tx);
	const load = async () => {
		const row = await notices.findById(noticeId);
		if (!row) throw new Error("copy without notice");
		return row;
	};
	const before = await load();
	const becameSecret = secret && !before.secret;
	if (becameSecret) {
		// Só esta cópia trouxe o segredo; vale para a publicação inteira.
		await notices.update(noticeId, { secret: true, sealReportedAt: null });
	}
	// Quem tratou não viu esta: pode ser outra parte intimada, com outro prazo. O aviso da original já se
	// encerrou; só o evento abaixo levanta outro.
	if (before.handledAt) {
		await recordCourtChange(ctx, uow, noticeId, { action: "copy_received" });
	}
	if (!becameSecret && !before.handledAt) return;
	await publishChange(
		uow,
		await load(),
		"rectified",
		becameSecret ? SECRET_COPY : COPY_RECEIVED,
	);
}
