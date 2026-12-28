import { cn } from "@rito/ui/lib/utils";
import {
	CircleAlertIcon,
	CircleCheckIcon,
	InfoIcon,
	TriangleAlertIcon,
} from "lucide-react";
import type * as React from "react";

const tones = {
	info: { icon: InfoIcon, className: "bg-info-soft [&>svg]:text-info" },
	success: {
		icon: CircleCheckIcon,
		className: "bg-success-soft [&>svg]:text-success",
	},
	warning: {
		icon: TriangleAlertIcon,
		className: "bg-warning-soft [&>svg]:text-warning",
	},
	danger: {
		icon: CircleAlertIcon,
		className: "bg-destructive-soft [&>svg]:text-destructive",
	},
};

/** Aviso que fica na tela. Para confirmar uma ação que deu certo, use `toast`. */
function Notice({
	tone = "info",
	title,
	children,
	className,
}: {
	tone?: keyof typeof tones;
	title?: React.ReactNode;
	children?: React.ReactNode;
	className?: string;
}) {
	const { icon: Icon, className: toneClass } = tones[tone];
	return (
		<div
			data-slot="notice"
			role={tone === "danger" ? "alert" : undefined}
			className={cn("flex gap-3 rounded-lg p-4", toneClass, className)}
		>
			<Icon aria-hidden className="mt-0.5 size-5 shrink-0" />
			<div className="min-w-0 flex-1 space-y-1">
				{title && <p className="font-semibold">{title}</p>}
				{children && <div className="space-y-2">{children}</div>}
			</div>
		</div>
	);
}

export { Notice };
