import type { Transaction } from "@rito/db";
import { asc, eq } from "drizzle-orm";
import { courtClosures } from "../../database/schema/index.ts";
import type { OfficeClosure } from "./calculate.ts";

/** Feriados e suspensões do escritório para um tribunal, no formato da conta. */
export async function loadClosures(
	tx: Transaction,
	courtCode: string,
): Promise<OfficeClosure[]> {
	return tx
		.select({
			startsOn: courtClosures.startsOn,
			endsOn: courtClosures.endsOn,
			kind: courtClosures.kind,
			reason: courtClosures.reason,
			locality: courtClosures.locality,
		})
		.from(courtClosures)
		.where(eq(courtClosures.courtCode, courtCode))
		.orderBy(asc(courtClosures.startsOn));
}
