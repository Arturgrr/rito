import { Tooltip as TooltipPrimitive } from "@base-ui/react/tooltip";
import type * as React from "react";

/** Nome de um botão só com ícone. Não aparece no toque: nada essencial pode ficar só aqui. */
function Tooltip({
	label,
	children,
}: {
	label: string;
	/** O botão, que também precisa de `aria-label`. */
	children: React.ReactElement;
}) {
	return (
		<TooltipPrimitive.Root>
			<TooltipPrimitive.Trigger delay={300} render={children} />
			<TooltipPrimitive.Portal>
				<TooltipPrimitive.Positioner sideOffset={6} className="z-50">
					<TooltipPrimitive.Popup className="bg-foreground text-background max-w-xs rounded-md px-2.5 py-1.5 text-sm">
						{label}
					</TooltipPrimitive.Popup>
				</TooltipPrimitive.Positioner>
			</TooltipPrimitive.Portal>
		</TooltipPrimitive.Root>
	);
}

export { Tooltip };
