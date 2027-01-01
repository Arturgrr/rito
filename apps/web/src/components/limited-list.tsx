import { Button } from "@rito/ui/components/button";
import { type ReactNode, useState } from "react";

/** Para linhas com `py-3.5`. Lista longa começa curta, mas sempre diz quantos itens ainda não apareceram. */
export function LimitedList<Item>({
	items,
	limit = 10,
	children,
}: {
	items: readonly Item[];
	limit?: number;
	children: (item: Item) => ReactNode;
}) {
	const [open, setOpen] = useState(false);
	const hidden = open ? 0 : items.length - limit;
	return (
		<>
			<ul className="-my-3.5 divide-y">
				{(hidden > 0 ? items.slice(0, limit) : items).map(children)}
			</ul>
			{hidden > 0 && (
				<Button
					variant="outline"
					className="self-start"
					onClick={() => setOpen(true)}
				>
					{hidden === 1 ? "Mostrar mais 1" : `Mostrar mais ${hidden}`}
				</Button>
			)}
		</>
	);
}
