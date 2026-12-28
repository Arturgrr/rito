import { Field } from "@rito/ui/components/field";
import { Input, type InputProps } from "@rito/ui/components/input";
import type { ReactNode } from "react";
import { maskWhileTyping } from "@/lib/masks.ts";

/** A parte do campo do TanStack Form usada aqui. Passe o `field` de `form.AppField`. */
interface TextFieldState {
	name: string;
	state: { value: string; meta: { errors: readonly unknown[] } };
	handleChange: (value: string) => void;
	handleBlur: () => void;
}

/** Campo de texto que se pontua sozinho (CPF, telefone, número de processo, hora). */
export function MaskedField({
	field,
	mask,
	maskOnBlurOnly = false,
	label,
	hint,
	error,
	optional,
	className,
	...input
}: {
	field: TextFieldState;
	mask: (text: string) => string;
	/** Para formatos livres, como a hora: só arruma quando a pessoa sai do campo. */
	maskOnBlurOnly?: boolean;
	label: ReactNode;
	hint?: ReactNode;
	/** Erro que não veio da validação do formulário, por exemplo da API. */
	error?: string | undefined;
	optional?: boolean;
	className?: string;
} & Omit<InputProps, "value" | "onChange" | "onBlur" | "name" | "className">) {
	const [first] = field.state.meta.errors;
	return (
		<Field
			label={label}
			hint={hint}
			error={messageOf(first) ?? error}
			{...(optional === undefined ? {} : { optional })}
			{...(className === undefined ? {} : { className })}
		>
			<Input
				name={field.name}
				value={field.state.value}
				autoComplete="off"
				onChange={(event) => {
					const typed = event.currentTarget.value;
					field.handleChange(
						maskOnBlurOnly
							? typed
							: maskWhileTyping(field.state.value, typed, mask),
					);
				}}
				onBlur={() => {
					const settled = mask(field.state.value);
					if (settled !== field.state.value) field.handleChange(settled);
					field.handleBlur();
				}}
				{...input}
			/>
		</Field>
	);
}

function messageOf(error: unknown): string | undefined {
	return typeof error === "object" &&
		error !== null &&
		"message" in error &&
		typeof error.message === "string"
		? error.message
		: undefined;
}
