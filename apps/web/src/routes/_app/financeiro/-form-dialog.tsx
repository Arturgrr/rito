import {
	Dialog,
	DialogContent,
	DialogTrigger,
} from "@rito/ui/components/dialog";
import { type ReactElement, type ReactNode, useState } from "react";

/** Janela aberta por um botão. O formulário nasce ao abrir, sempre com os dados atuais. */
export function FormDialog({
	trigger,
	title,
	description,
	children,
}: {
	trigger: ReactElement;
	title: string;
	description?: string;
	children: (onDone: () => void) => ReactNode;
}) {
	const [open, setOpen] = useState(false);
	return (
		<Dialog open={open} onOpenChange={setOpen}>
			<DialogTrigger render={trigger} />
			<DialogContent title={title} description={description}>
				{children(() => setOpen(false))}
			</DialogContent>
		</Dialog>
	);
}
