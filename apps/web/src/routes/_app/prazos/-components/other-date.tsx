import { cn } from "@rito/ui/lib/utils";
import { describeAlternative } from "../-calculation.ts";
import type { Deadline } from "../-queries.ts";

/** A outra data possível, ao lado da escolhida até alguém confirmar. Se for antes, não pode passar batida. */
export function OtherDate({
	alternative,
	dueOn,
	used,
}: Pick<Deadline, "alternative" | "dueOn"> & {
	used?: Parameters<typeof describeAlternative>[2];
}) {
	if (!alternative) return null;
	return (
		<p
			className={cn(
				"tabular-nums",
				alternative.dueOn < dueOn && "font-semibold",
			)}
		>
			{describeAlternative(alternative, dueOn, used)}
		</p>
	);
}
