import { Field as FieldPrimitive } from "@base-ui/react/field";
import { controlClass } from "@rito/ui/components/input";
import { cn } from "@rito/ui/lib/utils";
import type * as React from "react";

/** Cresce com o texto. */
function Textarea({ className, ...props }: React.ComponentProps<"textarea">) {
	return (
		<FieldPrimitive.Control
			render={
				<textarea
					data-slot="textarea"
					className={cn(
						controlClass,
						"field-sizing-content max-h-96 min-h-28 px-3 py-2.5 leading-normal",
						className,
					)}
					{...props}
				/>
			}
		/>
	);
}

export { Textarea };
