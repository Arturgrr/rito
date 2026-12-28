import { AlertDialog as AlertDialogPrimitive } from "@base-ui/react/alert-dialog";
import { overlayClass } from "@rito/ui/components/dialog";
import { cn } from "@rito/ui/lib/utils";
import type * as React from "react";

const AlertDialog = AlertDialogPrimitive.Root;
const AlertDialogTrigger = AlertDialogPrimitive.Trigger;
const AlertDialogClose = AlertDialogPrimitive.Close;

/** Pergunta que precisa de resposta: clicar fora não fecha. Quase sempre `ConfirmAction` basta. */
function AlertDialogContent({
	className,
	title,
	description,
	children,
	...props
}: Omit<AlertDialogPrimitive.Popup.Props, "className" | "title"> & {
	className?: string;
	title: React.ReactNode;
	description?: React.ReactNode;
}) {
	return (
		<AlertDialogPrimitive.Portal>
			<AlertDialogPrimitive.Backdrop className={overlayClass} />
			<AlertDialogPrimitive.Popup
				data-slot="alert-dialog"
				className={cn(
					"bg-popover text-popover-foreground data-closed:animate-out data-open:animate-in data-closed:fade-out-0 data-open:fade-in-0 fixed top-1/2 left-1/2 z-50 flex max-h-[calc(100dvh-2rem)] w-[calc(100vw-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 flex-col gap-5 overflow-y-auto rounded-xl border p-5 shadow-lg duration-150 outline-none sm:p-6",
					className,
				)}
				{...props}
			>
				<div>
					<AlertDialogPrimitive.Title className="text-xl leading-snug font-semibold">
						{title}
					</AlertDialogPrimitive.Title>
					{description && (
						<AlertDialogPrimitive.Description
							className="text-muted-foreground mt-2"
							render={<div />}
						>
							{description}
						</AlertDialogPrimitive.Description>
					)}
				</div>
				{children}
			</AlertDialogPrimitive.Popup>
		</AlertDialogPrimitive.Portal>
	);
}

export {
	AlertDialog,
	AlertDialogClose,
	AlertDialogContent,
	AlertDialogTrigger,
};
