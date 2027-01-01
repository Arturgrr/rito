import { Dialog as DialogPrimitive } from "@base-ui/react/dialog";
import { DialogFooter } from "@rito/ui/components/dialog-footer";
import { GuardedDialog } from "@rito/ui/components/discard-guard";
import { closeButtonClass, overlayClass } from "@rito/ui/lib/overlay";
import { cn } from "@rito/ui/lib/utils";
import { XIcon } from "lucide-react";
import type * as React from "react";

const Dialog = GuardedDialog;
const DialogTrigger = DialogPrimitive.Trigger;
const DialogClose = DialogPrimitive.Close;

function DialogContent({
	className,
	title,
	description,
	children,
	...props
}: Omit<DialogPrimitive.Popup.Props, "className" | "title"> & {
	className?: string;
	/** Obrigatório: é o nome da janela para leitor de tela. */
	title: React.ReactNode;
	description?: React.ReactNode;
}) {
	return (
		<DialogPrimitive.Portal>
			<DialogPrimitive.Backdrop className={overlayClass} />
			<DialogPrimitive.Popup
				data-slot="dialog"
				className={cn(
					"bg-popover text-popover-foreground data-closed:animate-out data-open:animate-in data-closed:fade-out-0 data-open:fade-in-0 fixed top-1/2 left-1/2 z-50 flex max-h-[calc(100dvh-2rem)] w-[calc(100vw-2rem)] max-w-lg -translate-x-1/2 -translate-y-1/2 flex-col gap-5 overflow-y-auto rounded-xl border p-5 shadow-lg duration-150 outline-none sm:p-6",
					className,
				)}
				{...props}
			>
				<div className="pr-10">
					<DialogPrimitive.Title className="text-xl leading-snug font-semibold">
						{title}
					</DialogPrimitive.Title>
					{description && (
						<DialogPrimitive.Description className="text-muted-foreground mt-1.5">
							{description}
						</DialogPrimitive.Description>
					)}
				</div>
				{children}
				<DialogPrimitive.Close className={closeButtonClass} aria-label="Fechar">
					<XIcon aria-hidden className="size-5" />
				</DialogPrimitive.Close>
			</DialogPrimitive.Popup>
		</DialogPrimitive.Portal>
	);
}

export { Dialog, DialogClose, DialogContent, DialogFooter, DialogTrigger };
