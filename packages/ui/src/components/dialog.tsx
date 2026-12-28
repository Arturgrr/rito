import { Dialog as DialogPrimitive } from "@base-ui/react/dialog";
import { cn } from "@rito/ui/lib/utils";
import { XIcon } from "lucide-react";
import type * as React from "react";

const Dialog = DialogPrimitive.Root;
const DialogTrigger = DialogPrimitive.Trigger;
const DialogClose = DialogPrimitive.Close;

const overlayClass =
	"fixed inset-0 z-50 bg-black/50 duration-150 data-closed:animate-out data-open:animate-in data-closed:fade-out-0 data-open:fade-in-0";

const closeButtonClass =
	"absolute top-2 right-2 grid size-11 place-items-center rounded-lg text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50";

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

export {
	closeButtonClass,
	Dialog,
	DialogClose,
	DialogContent,
	DialogFooter,
	DialogTrigger,
	overlayClass,
};
