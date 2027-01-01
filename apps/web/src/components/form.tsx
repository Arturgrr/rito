import { Button, type ButtonProps } from "@rito/ui/components/button";
import { CheckboxLabel } from "@rito/ui/components/checkbox";
import { Combobox } from "@rito/ui/components/combobox";
import { DateField as DateInput } from "@rito/ui/components/date-field";
import { useUnsavedChanges } from "@rito/ui/components/discard-guard";
import { Field } from "@rito/ui/components/field";
import { Input, type InputProps } from "@rito/ui/components/input";
import { PasswordInput } from "@rito/ui/components/password-input";
import { Select } from "@rito/ui/components/select";
import { Textarea } from "@rito/ui/components/textarea";
import { createFormHook, createFormHookContexts } from "@tanstack/react-form";
import {
	type ComponentProps,
	type ReactNode,
	useCallback,
	useEffect,
	useRef,
} from "react";
import { registerTypedText } from "@/lib/typed-text.ts";
import { SessionExpired } from "./session-expired.tsx";
import { UnsavedGuard } from "./unsaved-guard.tsx";

/*
 * Formulários do Rito. Exemplo completo em `routes/_app/configuracoes/-components/add-oab.tsx`:
 *
 *   const form = useAppForm({
 *     defaultValues: { name: "" },
 *     validationLogic: revalidateLogic(),
 *     validators: { onDynamic: schema },
 *     onSubmit: ({ value }) => mutation.mutateAsync(value),
 *   });
 *   <form.AppForm>
 *     <form.Form>
 *       <form.AppField name="name">{(field) => <field.TextField label="Nome" />}</form.AppField>
 *       <form.SubmitButton>Salvar</form.SubmitButton>
 *     </form.Form>
 *   </form.AppForm>
 */
const { fieldContext, formContext, useFieldContext, useFormContext } =
	createFormHookContexts();

interface Common {
	label: ReactNode;
	hint?: ReactNode;
	optional?: boolean;
	className?: string;
}

function useField<Value>() {
	const field = useFieldContext<Value>();
	const [first] = field.state.meta.errors as (
		| { message?: string }
		| undefined
	)[];
	return { field, error: first?.message };
}

function common({ label, hint, optional, className }: Common) {
	return {
		label,
		hint,
		...(optional === undefined ? {} : { optional }),
		...(className === undefined ? {} : { className }),
	};
}

type TextProps = Common &
	Omit<InputProps, "value" | "onChange" | "onBlur" | "name" | keyof Common>;

function TextField({ label, hint, optional, className, ...input }: TextProps) {
	const { field, error } = useField<string>();
	return (
		<Field {...common({ label, hint, optional, className })} error={error}>
			<Input
				name={field.name}
				value={field.state.value}
				onBlur={field.handleBlur}
				onChange={(event) => field.handleChange(event.currentTarget.value)}
				{...input}
			/>
		</Field>
	);
}

function PasswordField({
	label,
	hint,
	optional,
	className,
	...input
}: TextProps) {
	const { field, error } = useField<string>();
	return (
		<Field {...common({ label, hint, optional, className })} error={error}>
			<PasswordInput
				name={field.name}
				value={field.state.value}
				onBlur={field.handleBlur}
				onChange={(event) => field.handleChange(event.currentTarget.value)}
				{...input}
			/>
		</Field>
	);
}

function TextareaField({
	label,
	hint,
	optional,
	className,
	...input
}: Common &
	Omit<
		ComponentProps<typeof Textarea>,
		"value" | "onChange" | "onBlur" | "name" | keyof Common
	>) {
	const { field, error } = useField<string>();
	return (
		<Field {...common({ label, hint, optional, className })} error={error}>
			<Textarea
				name={field.name}
				value={field.state.value}
				onBlur={field.handleBlur}
				onChange={(event) => field.handleChange(event.currentTarget.value)}
				{...input}
			/>
		</Field>
	);
}

/** Valor `AAAA-MM-DD` ou `""`. Valide com `z.iso.date("...")`. */
function DateField({
	label,
	hint,
	optional,
	className,
	...input
}: Common &
	Pick<ComponentProps<typeof DateInput>, "min" | "max" | "disabled">) {
	const { field, error } = useField<string>();
	return (
		<Field {...common({ label, hint, optional, className })} error={error}>
			<DateInput
				value={field.state.value}
				onBlur={field.handleBlur}
				onValueChange={field.handleChange}
				{...input}
			/>
		</Field>
	);
}

/** Valor `string | null`. */
function SelectField({
	label,
	hint,
	optional,
	className,
	...input
}: Common &
	Pick<
		ComponentProps<typeof Select<string>>,
		"options" | "placeholder" | "disabled"
	>) {
	const { field, error } = useField<string | null>();
	return (
		<Field {...common({ label, hint, optional, className })} error={error}>
			<Select
				value={field.state.value || null}
				onValueChange={field.handleChange}
				{...input}
			/>
		</Field>
	);
}

/** Valor `ComboboxOption | null`: envie `value.cliente?.value` para a API. */
function ComboboxField({
	label,
	hint,
	optional,
	className,
	...input
}: Common &
	Omit<
		ComponentProps<typeof Combobox>,
		"value" | "onValueChange" | "aria-label" | "className"
	>) {
	const { field, error } = useField<ComponentProps<typeof Combobox>["value"]>();
	return (
		<Field {...common({ label, hint, optional, className })} error={error}>
			<Combobox
				value={field.state.value}
				onValueChange={field.handleChange}
				{...input}
			/>
		</Field>
	);
}

function CheckboxField({ label }: Pick<Common, "label">) {
	const { field } = useField<boolean>();
	return (
		<CheckboxLabel
			name={field.name}
			checked={field.state.value}
			onCheckedChange={field.handleChange}
		>
			{label}
		</CheckboxLabel>
	);
}

/**
 * Valida ao enviar e leva o foco ao primeiro campo com erro.
 *
 * Também guarda o que foi digitado: dentro de `Dialog` ou `Sheet`, fechar ou voltar pergunta antes; e, se a
 * sessão vencer, a tela não é trocada pelo login. Formulário de página precisa ainda de `UnsavedGuard`.
 */
function Form({
	children,
	className,
}: {
	children: ReactNode;
	className?: string;
}) {
	const form = useFormContext();
	const element = useRef<HTMLFormElement>(null);
	const hasChanges = useCallback(() => !form.state.isDefaultValue, [form]);
	useEffect(() => registerTypedText(hasChanges), [hasChanges]);
	// Enviando, quem fecha a janela ou troca de tela é o próprio formulário.
	const wouldLoseText = useUnsavedChanges(
		() => hasChanges() && !form.state.isSubmitting,
	);
	return (
		<form
			ref={element}
			noValidate
			className={className ?? "flex flex-col gap-5"}
			onSubmit={async (event) => {
				event.preventDefault();
				event.stopPropagation();
				if (form.state.isSubmitting) return;
				try {
					await form.handleSubmit();
				} catch {
					// Falha da API: a mutação já avisou, e o formulário fica como estava.
				}
				if (!form.state.isValid) {
					// O React ainda vai marcar os campos inválidos.
					requestAnimationFrame(() =>
						element.current
							?.querySelector<HTMLElement>("[aria-invalid='true']")
							?.focus(),
					);
				}
			}}
		>
			{wouldLoseText && <UnsavedGuard hasChanges={wouldLoseText} />}
			<SessionExpired />
			{children}
		</form>
	);
}

function SubmitButton({ pending = false, ...props }: ButtonProps) {
	const form = useFormContext();
	return (
		<form.Subscribe selector={(state) => state.isSubmitting}>
			{(isSubmitting) => (
				<Button type="submit" pending={isSubmitting || pending} {...props} />
			)}
		</form.Subscribe>
	);
}

export const { useAppForm } = createFormHook({
	fieldContext,
	formContext,
	fieldComponents: {
		TextField,
		PasswordField,
		TextareaField,
		DateField,
		SelectField,
		ComboboxField,
		CheckboxField,
	},
	formComponents: { Form, SubmitButton },
});

export { revalidateLogic } from "@tanstack/react-form";
