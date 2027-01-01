import { AppError, addDays, type CivilDate, notFound } from "@rito/module-kit";
import type {
	NoticeRecord,
	NoticeRepository,
} from "../../repositories/notice-repository.ts";
import { hashOf } from "./content-hash.ts";

/** Marcar em massa é para o que é antigo; o recente se lê uma a uma. */
const OLDER_THAN_DAYS = 5;

export async function requireNotice(
	notices: NoticeRepository,
	id: string,
	options: { lock?: boolean } = {},
): Promise<NoticeRecord> {
	const row = await notices.findById(id, options);
	if (!row) throw notFound("Publicação");
	return row;
}

export function assertOld(availableThrough: CivilDate, now: CivilDate) {
	if (availableThrough <= addDays(now, -OLDER_THAN_DAYS)) return;
	throw new AppError(
		"invalid_input",
		`Só dá para marcar de uma vez publicações de ${OLDER_THAN_DAYS} dias atrás ou mais antigas. As recentes precisam ser lidas uma a uma.`,
	);
}

/** Muda se uma publicação entra, sai ou é alterada pelo tribunal. */
export const fingerprintOf = (
	rows: readonly { id: string; version: number }[],
) => hashOf(...rows.map(({ id, version }) => `${id}:${version}`));
