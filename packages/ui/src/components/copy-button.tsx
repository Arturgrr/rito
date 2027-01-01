import { Button, type ButtonProps } from "@rito/ui/components/button";
import { toast } from "@rito/ui/components/toast";
import { CheckIcon, CopyIcon } from "lucide-react";
import { useEffect, useState } from "react";

function CopyButton({
	text,
	children = "Copiar",
	...props
}: Omit<ButtonProps, "onClick"> & { text: string }) {
	const [copied, setCopied] = useState(false);

	useEffect(() => {
		if (!copied) return;
		const timer = setTimeout(() => setCopied(false), 2500);
		return () => clearTimeout(timer);
	}, [copied]);

	async function copy() {
		try {
			await navigator.clipboard.writeText(text);
			setCopied(true);
		} catch {
			toast.error("Não foi possível copiar. Selecione o texto e copie.");
		}
	}

	return (
		<Button variant="outline" onClick={copy} {...props}>
			{copied ? <CheckIcon aria-hidden /> : <CopyIcon aria-hidden />}
			<span aria-live="polite">{copied ? "Copiado" : children}</span>
		</Button>
	);
}

export { CopyButton };
