import { Input, type InputProps } from "@rito/ui/components/input";
import { cn } from "@rito/ui/lib/utils";
import { EyeIcon, EyeOffIcon } from "lucide-react";
import { useState } from "react";

function PasswordInput({ className, ...props }: Omit<InputProps, "type">) {
	const [visible, setVisible] = useState(false);
	const Icon = visible ? EyeOffIcon : EyeIcon;
	return (
		<div className="relative">
			<Input
				type={visible ? "text" : "password"}
				autoCapitalize="none"
				autoCorrect="off"
				spellCheck={false}
				className={cn("pr-12", className)}
				{...props}
			/>
			<button
				type="button"
				aria-label={visible ? "Esconder a senha" : "Mostrar a senha"}
				aria-pressed={visible}
				className="text-muted-foreground hover:text-foreground focus-visible:ring-ring/50 absolute inset-y-0 right-0 grid w-11 place-items-center rounded-r-lg outline-none focus-visible:ring-3"
				onClick={() => setVisible((current) => !current)}
			>
				<Icon aria-hidden className="size-5" />
			</button>
		</div>
	);
}

export { PasswordInput };
