import { Dialog as DialogPrimitive } from "@base-ui/react/dialog";
import { GuardedDialog } from "@rito/ui/components/discard-guard";
import { closeButtonClass, overlayClass } from "@rito/ui/lib/overlay";
import { cn } from "@rito/ui/lib/utils";
import { XIcon } from "lucide-react";
import type * as React from "react";

const Sheet = GuardedDialog;
const SheetTrigger = DialogPrimitive.Trigger;
const SheetClose = DialogPrimitive.Close;

const sides = {
	right:
		"inset-y-0 right-0 h-dvh w-full border-l sm:max-w-lg data-closed:slide-out-to-right data-open:slide-in-from-right",
	bottom:
		"inset-x-0 bottom-0 max-h-[85dvh] rounded-t-xl border-t pb-[env(safe-area-inset-bottom)] data-closed:slide-out-to-bottom data-open:slide-in-from-bottom",
};

/** Painel lateral para ver ou editar um item sem sair da lista. Embaixo, no celular, para menus. */
function SheetContent({
	className,
	side = "right",
	title,
	description,
	children,
	...props
}: Omit<DialogPrimitive.Popup.Props, "className" | "title"> & {
	className?: string;
	side?: keyof typeof sides;
	title: React.ReactNode;
	description?: React.ReactNode;
}) {
	return (
		<DialogPrimitive.Portal>
			<DialogPrimitive.Backdrop className={overlayClass} />
			<DialogPrimitive.Popup
				data-slot="sheet"
				className={cn(
					"bg-popover text-popover-foreground data-closed:animate-out data-open:animate-in fixed z-50 flex flex-col shadow-lg duration-200 outline-none",
					sides[side],
					className,
				)}
				{...props}
			>
				<div className="p-5 pr-14 pb-3">
					<DialogPrimitive.Title className="text-xl leading-snug font-semibold">
						{title}
					</DialogPrimitive.Title>
					{description && (
						<DialogPrimitive.Description className="text-muted-foreground mt-1">
							{description}
						</DialogPrimitive.Description>
					)}
				</div>
				<div className="min-h-0 flex-1 overflow-y-auto px-5 pb-5">
					{children}
				</div>
				<DialogPrimitive.Close className={closeButtonClass} aria-label="Fechar">
					<XIcon aria-hidden className="size-5" />
				</DialogPrimitive.Close>
			</DialogPrimitive.Popup>
		</DialogPrimitive.Portal>
	);
}

export { Sheet, SheetClose, SheetContent, SheetTrigger };
