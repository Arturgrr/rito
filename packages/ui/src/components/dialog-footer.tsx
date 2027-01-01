import { cn } from "@rito/ui/lib/utils";
import type * as React from "react";

/** Botões da janela: no celular ficam empilhados, com a ação principal em cima. */
function DialogFooter({ className, ...props }: React.ComponentProps<"div">) {
	return (
		<div
			className={cn(
				"flex flex-col-reverse gap-3 sm:flex-row sm:justify-end",
				className,
			)}
			{...props}
		/>
	);
}

export { DialogFooter };
