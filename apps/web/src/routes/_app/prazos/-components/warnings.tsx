export function Warnings({ items }: { items: readonly string[] }) {
	const [only] = items;
	if (items.length === 1) return <p className="wrap-anywhere">{only}</p>;
	return (
		<ul className="list-disc space-y-2 pl-5">
			{items.map((text) => (
				<li key={text} className="wrap-anywhere">
					{text}
				</li>
			))}
		</ul>
	);
}
