import { addDays } from "@rito/ui/lib/civil-date";
import type { Deadline, DeadlineDetail } from "./-queries.ts";

type Dated = Pick<Deadline, "earliestOn" | "status" | "needsReading">;

export interface DeadlineGroups<Item> {
	/** Confirmados e sugestões que vencem, ou podem vencer, no período. */
	overdue: Item[];
	today: Item[];
	week: Item[];
	/** Sugestões que só vencem depois. As mais próximas ficam nas listas por data, marcadas. */
	toConfirm: Item[];
	later: Item[];
	/** Publicações sem prazo claro, da mais nova para a mais antiga. A data delas é só provisória. */
	readings: Item[];
}

/** Separa os prazos por resolver pela data mais cedo em que podem vencer. */
export function groupDeadlines<Item extends Dated>(
	items: readonly Item[],
	today: string,
): DeadlineGroups<Item> {
	const groups: DeadlineGroups<Item> = {
		overdue: [],
		today: [],
		week: [],
		toConfirm: [],
		later: [],
		readings: [],
	};
	const endOfWeek = addDays(today, 7);
	const ordered = items
		.filter((item) => item.status === "proposed" || item.status === "open")
		.sort((a, b) => a.earliestOn.localeCompare(b.earliestOn));
	for (const item of ordered) {
		const { earliestOn, needsReading, status } = item;
		if (needsReading) groups.readings.unshift(item);
		else if (earliestOn < today) groups.overdue.push(item);
		else if (earliestOn === today) groups.today.push(item);
		else if (earliestOn <= endOfWeek) groups.week.push(item);
		else if (status === "proposed") groups.toConfirm.push(item);
		else groups.later.push(item);
	}
	// Vencidos confirmados primeiro; depois as sugestões, das mais recentes, que ainda podem ser salvas.
	groups.overdue = [
		...groups.overdue.filter(({ status }) => status === "open"),
		...groups.overdue.filter(({ status }) => status === "proposed").reverse(),
	];
	return groups;
}

/** Prazos ligados a este. Dois prazos da mesma publicação valem os dois; de republicação, talvez só um. */
export function groupRelated(related: DeadlineDetail["related"]) {
	const of = (relation: (typeof related)[number]["relation"]) =>
		related.filter((item) => item.relation === relation);
	return [
		{
			title: "Outros prazos da mesma publicação",
			description: undefined,
			items: of("same_notice"),
		},
		{
			title: "Prazos da outra publicação",
			description:
				"A mesma decisão foi publicada mais de uma vez. Veja qual prazo vale.",
			items: of("republication"),
		},
	].filter(({ items }) => items.length > 0);
}
