import { Button as ButtonPrimitive } from "@base-ui/react/button";
import { cn } from "@rito/ui/lib/utils";
import { cva, type VariantProps } from "class-variance-authority";
import { Loader2Icon } from "lucide-react";

const buttonVariants = cva(
	"focus-visible:ring-ring inline-flex shrink-0 items-center justify-center gap-2 rounded-lg border border-transparent font-medium whitespace-nowrap transition-colors outline-none select-none focus-visible:ring-3 data-disabled:pointer-events-none data-disabled:opacity-60 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-5",
	{
		variants: {
			variant: {
				default: "bg-primary text-primary-foreground hover:bg-primary/90",
				outline:
					"border-input bg-card text-foreground hover:bg-accent hover:text-accent-foreground aria-expanded:bg-accent",
				secondary: "bg-secondary text-secondary-foreground hover:bg-accent",
				ghost:
					"text-foreground hover:bg-accent hover:text-accent-foreground aria-expanded:bg-accent",
				destructive:
					"bg-destructive text-destructive-foreground hover:bg-destructive/90",
				link: "text-primary underline underline-offset-4 hover:no-underline",
			},
			size: {
				default: "h-11 px-4 text-base",
				sm: "h-9 px-3 text-sm [&_svg:not([class*='size-'])]:size-4",
				icon: "size-11",
				"icon-sm": "size-9",
				/** Dentro de um texto, sem altura própria. No toque, a área cresce sem empurrar o que está em volta. */
				inline:
					"h-auto px-0 text-[length:inherit] pointer-coarse:-my-2.5 pointer-coarse:py-2.5",
			},
		},
		defaultVariants: {
			variant: "default",
			size: "default",
		},
	},
);

type ButtonProps = ButtonPrimitive.Props &
	VariantProps<typeof buttonVariants> & {
		/** Mostra que está trabalhando e impede um segundo clique. */
		pending?: boolean;
	};

function Button({
	className,
	variant,
	size,
	pending = false,
	disabled,
	children,
	type = "button",
	...props
}: ButtonProps) {
	return (
		<ButtonPrimitive
			data-slot="button"
			type={type}
			className={cn(buttonVariants({ variant, size }), className)}
			disabled={disabled || pending}
			// Botão desligado perde o foco, e quem usa teclado voltaria ao começo da página.
			focusableWhenDisabled={pending}
			aria-busy={pending || undefined}
			{...props}
		>
			{pending && <Loader2Icon aria-hidden className="animate-spin" />}
			{children}
		</ButtonPrimitive>
	);
}

export { Button, type ButtonProps, buttonVariants };
