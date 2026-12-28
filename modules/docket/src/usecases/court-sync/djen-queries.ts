import type {
	CourtCommunication,
	DjenFilter,
} from "../../providers/djen-provider.ts";
import type { SyncCursorRecord } from "../../repositories/sync-cursor-repository.ts";
import { oabQueries, ownership } from "./oab.ts";

export interface Query {
	filter: DjenFilter;
	/** Só mais uma grafia da mesma OAB: recusa do DJEN não é falha da consulta. */
	optional: boolean;
	classify(
		item: CourtCommunication,
	): "certain" | "doubtful" | "other" | "unrelated";
}

export function queriesFor(
	cursor: Pick<SyncCursorRecord, "targetKind" | "targetKey" | "lawyerName">,
): Query[] {
	const { targetKind, targetKey, lawyerName } = cursor;
	if (targetKind === "proceeding") {
		return [
			{
				filter: { cnjNumber: targetKey },
				optional: false,
				classify: (item) =>
					item.cnjNumber === targetKey ? "certain" : "unrelated",
			},
		];
	}
	const [state = "", number = ""] = targetKey.split(":");
	const target = { state, number, lawyerName };
	return oabQueries(target).map((query) => ({
		filter: { oabNumber: query.number, oabState: state },
		optional: query.optional,
		classify: (item) => ownership(item.lawyers, target),
	}));
}
