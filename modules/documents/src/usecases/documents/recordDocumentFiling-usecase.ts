import type { ModuleDb } from "@rito/db";
import {
	AppError,
	assertHuman,
	type CivilDate,
	type RequestContext,
	today,
} from "@rito/module-kit";
import { DocumentFilingRepository } from "../../repositories/document-filing-repository.ts";
import { DocumentRepository } from "../../repositories/document-repository.ts";
import { requireDocument } from "./document-rules.ts";

/** Só anota o protocolo que a pessoa fez no site do tribunal. Repetir corrige data ou número. */
export class RecordDocumentFilingUseCase {
	readonly #db: ModuleDb;
	readonly #now: () => Date;

	constructor(deps: { db: ModuleDb; now: () => Date }) {
		this.#db = deps.db;
		this.#now = deps.now;
	}

	async execute(
		ctx: RequestContext,
		id: string,
		data: { filedOn: CivilDate; protocolNumber: string },
	) {
		assertHuman(ctx, "document.record_filing");
		const { userId } = ctx.actor;
		if (data.filedOn > today(this.#now())) {
			throw new AppError(
				"invalid_input",
				"A data do protocolo não pode ser no futuro.",
			);
		}
		await this.#db.run(ctx, async ({ tx, audit }) => {
			await new DocumentRepository(tx).lock(id);
			const document = await requireDocument(ctx, tx, id);
			if (!document.approvalId) {
				throw new AppError(
					"conflict",
					"Aprove o documento antes de registrar o protocolo.",
				);
			}
			await new DocumentFilingRepository(tx).save(
				{
					...data,
					tenantId: ctx.tenantId,
					documentId: id,
					approvalId: document.approvalId,
					recordedByUserId: userId,
				},
				this.#now(),
			);
			await audit({
				action: document.filing
					? "document.filing_corrected"
					: "document.filed",
				entityType: "document",
				entityId: id,
				summary: document.filing
					? "Registro do protocolo corrigido."
					: "Protocolo feito fora do Rito foi registrado.",
			});
		});
	}
}
