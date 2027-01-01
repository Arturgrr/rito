import { Badge } from "@rito/ui/components/badge";
import { Button } from "@rito/ui/components/button";
import { CheckIcon, ChevronDownIcon } from "lucide-react";
import type { ReactNode } from "react";
import { useMarkStep } from "../-queries.ts";
import type { GuideStep } from "../-steps.tsx";

export function StepItem({
	step,
	number,
	done,
	open,
}: {
	step: GuideStep;
	number: number;
	done: boolean | undefined;
	/** O próximo passo já vem aberto. */
	open: boolean;
}) {
	const mark = useMarkStep();
	return (
		<li className="bg-card rounded-xl border">
			<details className="group" open={open}>
				<summary className="focus-visible:ring-ring flex min-h-16 cursor-pointer list-none items-center gap-3 rounded-xl px-4 py-3 outline-none focus-visible:ring-3 sm:px-6 [&::-webkit-details-marker]:hidden">
					<span
						aria-hidden
						className={
							done
								? "bg-success-soft text-success flex size-8 shrink-0 items-center justify-center rounded-full"
								: "bg-secondary flex size-8 shrink-0 items-center justify-center rounded-full font-semibold"
						}
					>
						{done ? <CheckIcon className="size-5" /> : number}
					</span>
					<h2 className="min-w-0 flex-1 text-lg font-semibold">{step.title}</h2>
					{done && <Badge tone="success">Pronto</Badge>}
					<ChevronDownIcon
						aria-hidden
						className="text-muted-foreground size-5 shrink-0 transition-transform group-open:rotate-180"
					/>
				</summary>
				<div className="space-y-4 border-t px-4 py-5 sm:px-6">
					<Part title="Por quê">{step.why}</Part>
					<Part title="Onde">{step.where}</Part>
					<Part title="Como">{step.how}</Part>
					<div className="flex flex-wrap gap-3 pt-1">
						{step.action}
						{step.mark && done === false && (
							<Button
								variant="outline"
								pending={mark.isPending}
								onClick={() => step.mark && mark.mutate(step.mark.step)}
							>
								<CheckIcon aria-hidden />
								{step.mark.label}
							</Button>
						)}
					</div>
				</div>
			</details>
		</li>
	);
}

function Part({ title, children }: { title: string; children: ReactNode }) {
	return (
		<section className="space-y-1">
			<h3 className="text-muted-foreground font-semibold">{title}</h3>
			<div className="space-y-2">{children}</div>
		</section>
	);
}
