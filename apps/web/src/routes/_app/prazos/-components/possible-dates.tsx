import { formatDayWithWeekday } from "@/lib/relative-date.ts";
import { describePossibilities } from "../-calculation.ts";
import type { Deadline, StoredCalculation } from "../-queries.ts";

/** As duas datas lado a lado, com a regra de cada uma, até alguém decidir qual vale. */
export function PossibleDates({
	calculation,
	alternative,
}: {
	calculation: StoredCalculation | null;
	alternative: Deadline["alternative"];
}) {
	if (!calculation || !alternative) return null;
	return (
		<ul className="space-y-1 tabular-nums">
			{describePossibilities(calculation, alternative).map(
				({ dueOn, rule }) => (
					<li key={dueOn}>
						<strong className="font-semibold">
							{formatDayWithWeekday(dueOn)}
						</strong>
						, {rule}
					</li>
				),
			)}
		</ul>
	);
}
