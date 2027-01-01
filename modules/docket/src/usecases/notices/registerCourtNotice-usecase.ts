import { randomUUID } from "node:crypto";
import type { ModuleDb } from "@rito/db";
import {
	AppError,
	assertHuman,
	type CivilDate,
	type RequestContext,
	today,
} from "@rito/module-kit";
import type { Clock } from "../../providers/clock-provider.ts";
import { NoticeCommunicationRepository } from "../../repositories/notice-communication-repository.ts";
import { contentHashOf, hashOf } from "./content-hash.ts";
import { isSecret, safeLink } from "./court-signals.ts";
import type { GetCourtNoticeUseCase } from "./getCourtNotice-usecase.ts";
import { nameOf } from "./notice-views.ts";
import { toPlainText } from "./plain-text.ts";
import type { PrepareNoticesUseCase } from "./prepareNotices-usecase.ts";
import { saveCommunications } from "./save-communications.ts";

export interface ManualNotice {
	courtCode: string;
	cnjNumber: string | null;
	availableOn: CivilDate;
	kind: string;
	court: string | null;
	text: string;
	link: string | null;
}

/** Publicação achada fora das consultas automáticas. Segue o mesmo caminho, inclusive o do prazo. */
export class RegisterCourtNoticeUseCase {
	readonly #db: ModuleDb;
	readonly #clock: Clock;
	readonly #prepareNotices: PrepareNoticesUseCase;
	readonly #getCourtNotice: GetCourtNoticeUseCase;

	constructor(deps: {
		db: ModuleDb;
		clock: Clock;
		prepareNotices: PrepareNoticesUseCase;
		getCourtNotice: GetCourtNoticeUseCase;
	}) {
		this.#db = deps.db;
		this.#clock = deps.clock;
		this.#prepareNotices = deps.prepareNotices;
		this.#getCourtNotice = deps.getCourtNotice;
	}

	async execute(ctx: RequestContext, data: ManualNotice) {
		assertHuman(ctx, "notice.create");
		if (data.availableOn > today(this.#clock.now())) {
			throw new AppError(
				"invalid_input",
				"A data de disponibilização não pode ser no futuro.",
			);
		}
		if (data.link && !safeLink(data.link)) {
			throw new AppError("invalid_input", "O link precisa começar com https.");
		}
		const text = toPlainText(data.text);
		const externalId = randomUUID();
		const prepared = await this.#prepareNotices.execute(ctx, [
			{
				...data,
				text,
				externalId,
				certificateHash: null,
				number: null,
				rawNumber: data.cnjNumber,
				documentType: null,
				className: null,
				medium: null,
				recipients: [],
				lawyers: [],
				contentHash: contentHashOf(text),
				rawHash: hashOf(data.availableOn, data.cnjNumber, data.kind, text),
				secret: isSecret(text),
				cancelled: false,
				cancelledOn: null,
				cancelReason: null,
			},
		]);
		const id = await this.#db.run(ctx, async (uow) => {
			const added = await saveCommunications(
				ctx,
				uow,
				"manual",
				prepared,
				this.#clock,
			);
			if (added === 0) {
				throw new AppError("conflict", "Esta publicação já está no Rito.");
			}
			const noticeId = await new NoticeCommunicationRepository(
				uow.tx,
			).findNoticeId("manual", externalId);
			if (!noticeId) throw new Error("manual notice was not stored");
			await uow.audit({
				action: "notice.created",
				entityType: "notice",
				entityId: noticeId,
				summary: `${nameOf(data)} foi cadastrada à mão.`,
			});
			return noticeId;
		});
		return this.#getCourtNotice.execute(ctx, id);
	}
}
