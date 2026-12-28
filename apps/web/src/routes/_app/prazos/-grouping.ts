import { addDays } from "@rito/ui/lib/civil-date";
import type { Deadline, DeadlineDetail } from "./-queries.ts";

type Dated = Pick<Deadline, "dueOn" | "status">;

export interface DeadlineGroups<Item> {
	/** Sugeridos por IA ou pelo Rito. Sem confirmação não contam como prazo certo. */
	toConfirm: Item[];
	overdue: Item[];
	today: Item[];
	week: Item[];
	later: Item[];
}

/** Separa os prazos por resolver pela data. Os que faltam confirmar ficam à parte. */
export function groupDeadlines<Item extends Dated>(
	items: readonly Item[],
	today: string,
): DeadlineGroups<Item> {
	const groups: DeadlineGroups<Item> = {
		toConfirm: [],
		overdue: [],
		today: [],
		week: [],
		later: [],
	};
	const endOfWeek = addDays(today, 7);
	const ordered = items
		.filter((item) => item.status === "proposed" || item.status === "open")
		.sort((a, b) => a.dueOn.localeCompare(b.dueOn));
	for (const item of ordered) {
		if (item.status === "proposed") groups.toConfirm.push(item);
		else if (item.dueOn < today) groups.overdue.push(item);
		else if (item.dueOn === today) groups.today.push(item);
		else if (item.dueOn <= endOfWeek) groups.week.push(item);
		else groups.later.push(item);
	}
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
