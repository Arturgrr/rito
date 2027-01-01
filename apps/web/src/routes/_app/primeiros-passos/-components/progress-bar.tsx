import { STEPS } from "../-progress.ts";

export function ProgressBar({ count }: { count: number }) {
	return (
		<div className="space-y-2">
			<p className="font-medium">
				{count} de {STEPS.length} prontos
			</p>
			<div
				aria-hidden
				className="bg-secondary h-2 overflow-hidden rounded-full"
			>
				<div
					className="bg-primary h-full rounded-full transition-[width]"
					style={{ width: `${(count / STEPS.length) * 100}%` }}
				/>
			</div>
		</div>
	);
}
