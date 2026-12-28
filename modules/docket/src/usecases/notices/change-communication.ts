import type { UnitOfWork } from "@rito/db";
import type { RequestContext } from "@rito/module-kit";
import {
	type NoticeCommunicationRecord,
	NoticeCommunicationRepository,
} from "../../repositories/notice-communication-repository.ts";
import { NoticeRepository } from "../../repositories/notice-repository.ts";
import {
	communicationOf,
	contentOf,
	createNotice,
	type NoticeOrigin,
	type PreparedCommunication,
	publishChange,
	publishLink,
	publishReceived,
	recordCourtChange,
	recordLink,
} from "./notice-records.ts";

/** O tribunal mudou ou cancelou uma comunicação já gravada. */
export async function changeCommunication(
	ctx: RequestContext,
	uow: UnitOfWork,
	origin: NoticeOrigin,
	entry: PreparedCommunication,
	known: NoticeCommunicationRecord,
	now: Date,
): Promise<"added" | "changed"> {
	const communications = new NoticeCommunicationRepository(uow.tx);
	const { item } = entry;
	const rectified = known.rawHash !== item.rawHash;
	const hasCopies = await communications.hasCopies(known.noticeId);
	if (rectified && hasCopies) {
		// Deixou de ser cópia das outras: vira publicação própria, com aviso próprio.
		const noticeId = await createNotice(ctx, uow, origin, entry, now);
		await communications.update(known.id, {
			...communicationOf(item),
			noticeId,
		});
		await settle(
			ctx,
			uow,
			known.noticeId,
			{ rectified: false, wasHandled: false, reason: null },
			now,
		);
		return "added";
	}
	await communications.update(known.id, communicationOf(item));
	const wasHandled =
		rectified && (await rectify(ctx, uow, known.noticeId, entry));
	await settle(
		ctx,
		uow,
		known.noticeId,
		{ rectified, wasHandled, reason: item.cancelReason },
		now,
	);
	return "changed";
}

/** Devolve se ela estava tratada: neste caso voltou para "não tratada" e alguém precisa saber. */
async function rectify(
	ctx: RequestContext,
	uow: UnitOfWork,
	noticeId: string,
	entry: PreparedCommunication,
): Promise<boolean> {
	const notices = new NoticeRepository(uow.tx);
	const before = await notices.findById(noticeId);
	if (!before) throw new Error("communication without notice");
	const sameProceeding = before.cnjNumber === entry.item.cnjNumber;
	// Consulta de processo que falhou não apaga um vínculo que continua valendo. Já o vínculo que a pessoa fez
	// valia para o número antigo: com outro número, segue o número novo ou fica sem caso, para ela rever.
	const keepLink = sameProceeding && (before.linkedBy || !entry.proceeding);
	const link = {
		proceedingId: keepLink
			? before.proceedingId
			: (entry.proceeding?.id ?? null),
		caseId: keepLink ? before.caseId : (entry.proceeding?.caseId ?? null),
	};
	const after = await notices.update(noticeId, {
		...contentOf(entry),
		// O segredo pode ser novidade desta versão: a rotina que avisa o módulo de casos confere.
		sealReportedAt: null,
		...link,
		linkedBy: keepLink ? before.linkedBy : null,
	});
	if (!after) throw new Error("communication without notice");
	await recordCourtChange(ctx, uow, noticeId, {
		action: "rectified",
		previous: {
			availableOn: before.availableOn,
			publishedOn: before.publishedOn,
			kind: before.kind,
			cnjNumber: before.cnjNumber,
			text: before.text,
		},
	});
	if (
		link.caseId !== before.caseId ||
		link.proceedingId !== before.proceedingId
	) {
		await recordLink(ctx, uow, after, null);
	} else if (before.linkedBy && !after.linkedBy) {
		// O caso é o mesmo (ou continua sem caso), mas a escolha da pessoa deixou de valer.
		await publishLink(uow, after);
	}
	return before.handledAt !== null;
}

/**
 * Acerta a situação depois de uma mudança e avisa os outros módulos. Só fica cancelada quando todas as cópias
 * foram canceladas. Retificada e cancelada de uma vez sai num aviso só, o da situação, já com os dados novos.
 */
async function settle(
	ctx: RequestContext,
	uow: UnitOfWork,
	noticeId: string,
	change: { rectified: boolean; wasHandled: boolean; reason: string | null },
	now: Date,
): Promise<void> {
	const notices = new NoticeRepository(uow.tx);
	const active = await new NoticeCommunicationRepository(uow.tx).hasActive(
		noticeId,
	);
	const status = active ? "active" : "cancelled";
	const moved = await notices.changeStatus(noticeId, status);
	if (!moved && !change.rectified) return;
	const action = active ? "reactivated" : "cancelled";
	if (moved) {
		await recordCourtChange(ctx, uow, noticeId, {
			action,
			note: change.reason,
		});
	}
	const row = await notices.findById(noticeId);
	if (!row) throw new Error("communication without notice");
	if (row.announcedAt) {
		await publishChange(
			uow,
			row,
			moved ? action : "rectified",
			moved ? change.reason : null,
		);
	} else if (row.status === "active") {
		await notices.update(noticeId, { announcedAt: now });
		await publishReceived(uow, row);
	} else if (change.wasHandled) {
		// Chegou já cancelada, sem aviso, e alguém a tratou. O texto mudou e ela segue cancelada.
		await notices.update(noticeId, { announcedAt: now });
		await publishChange(uow, row, "cancelled", change.reason);
	}
}
