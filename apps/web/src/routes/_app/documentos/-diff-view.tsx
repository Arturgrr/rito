import { cn } from "@rito/ui/lib/utils";
import { useMemo } from "react";
import { type DiffLine, diffTexts } from "./-diff.ts";

const LINE: Record<DiffLine["kind"], string> = {
	same: "",
	changed: "",
	removed: "bg-destructive-soft",
	added: "bg-success-soft",
};

/** Riscado saiu, sublinhado entrou: a diferença não depende só da cor. */
export function DiffView({
	before,
	after,
	removed = "saiu",
	added = "entrou",
}: {
	before: string;
	after: string;
	removed?: string;
	added?: string;
}) {
	const lines = useMemo(() => diffTexts(before, after), [before, after]);
	if (lines.every(({ kind }) => kind === "same")) {
		return <p>Os dois textos são iguais.</p>;
	}
	return (
		<div className="space-y-3">
			<p className="text-muted-foreground">
				<del className="bg-destructive-soft text-destructive rounded px-1">
					Riscado
				</del>{" "}
				{removed}.{" "}
				<ins className="bg-success-soft text-success rounded px-1">
					Sublinhado
				</ins>{" "}
				{added}.
			</p>
			<div className="bg-card max-h-[70dvh] space-y-2 overflow-y-auto rounded-xl border p-4 leading-relaxed wrap-anywhere">
				{lines.map((line, index) => (
					<p key={index} className={cn("rounded px-1", LINE[line.kind])}>
						{line.parts.map(({ kind, text }, part) =>
							kind === "same" ? (
								text
							) : kind === "removed" ? (
								<del
									key={part}
									className="bg-destructive-soft text-destructive rounded"
								>
									{text}
								</del>
							) : (
								<ins
									key={part}
									className="bg-success-soft text-success rounded"
								>
									{text}
								</ins>
							),
						)}
					</p>
				))}
			</div>
		</div>
	);
}
