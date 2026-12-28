import { encode } from "uqr";

/** Sempre preto no branco, também no tema escuro: é o que as câmeras leem melhor. */
export function QrCode({ value, label }: { value: string; label: string }) {
	const { data, size } = encode(value, { border: 3 });
	const path = data
		.flatMap((row, y) =>
			row.map((dark, x) => (dark ? `M${x} ${y}h1v1h-1z` : "")),
		)
		.join("");
	return (
		<svg
			viewBox={`0 0 ${size} ${size}`}
			role="img"
			aria-label={label}
			shapeRendering="crispEdges"
			className="aspect-square w-full max-w-60 rounded-lg border bg-white"
		>
			<path d={path} fill="#000" />
		</svg>
	);
}
