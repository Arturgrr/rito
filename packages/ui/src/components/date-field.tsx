import { Popover } from "@base-ui/react/popover";
import { Button } from "@rito/ui/components/button";
import { Input } from "@rito/ui/components/input";
import { popupClass } from "@rito/ui/components/select";
import {
	addDays,
	addMonths,
	formatCivilDate,
	formatCivilDateLong,
	formatMonth,
	isCivilDate,
	maskDate,
	monthGrid,
	parseBrazilianDate,
	todayInOffice,
} from "@rito/ui/lib/civil-date";
import { cn } from "@rito/ui/lib/utils";
import { CalendarIcon, ChevronLeftIcon, ChevronRightIcon } from "lucide-react";
import { type KeyboardEvent, useEffect, useRef, useState } from "react";

/**
 * Data civil: recebe e devolve `AAAA-MM-DD`, mostra `dd/mm/aaaa`, nunca passa por fuso horário.
 *
 * Enquanto a data está incompleta ou não existe (31/02), devolve o texto digitado como está.
 * Assim a validação do formulário (`z.iso.date()`) reprova, em vez de salvar "sem data" calada.
 * Vazio devolve `""`.
 */
function DateField({
	value,
	onValueChange,
	onBlur,
	min,
	max,
	disabled,
	className,
	"aria-label": ariaLabel,
}: {
	value: string;
	onValueChange: (value: string) => void;
	onBlur?: () => void;
	min?: string;
	max?: string;
	disabled?: boolean;
	className?: string;
	"aria-label"?: string;
}) {
	const [open, setOpen] = useState(false);
	const text = formatCivilDate(value);
	const change = (next: string) =>
		onValueChange(parseBrazilianDate(next) ?? next);

	return (
		<div className={cn("relative max-w-56", className)}>
			<Input
				inputMode="numeric"
				autoComplete="off"
				placeholder="dd/mm/aaaa"
				aria-label={ariaLabel}
				className="pr-12 tabular-nums"
				disabled={disabled}
				value={text}
				onChange={(event) => {
					const { value: typed, selectionEnd } = event.currentTarget;
					// Corrigindo no meio ou apagando, a máscara só atrapalharia o cursor.
					const typingAtEnd =
						typed.length > text.length && selectionEnd === typed.length;
					change(
						typingAtEnd
							? maskDate(typed)
							: typed.replace(/[^\d/]/g, "").slice(0, 10),
					);
				}}
				onBlur={() => {
					change(maskDate(text));
					onBlur?.();
				}}
			/>
			<Popover.Root open={open} onOpenChange={setOpen}>
				<Popover.Trigger
					disabled={disabled}
					aria-label="Escolher no calendário"
					className="text-muted-foreground hover:text-foreground focus-visible:ring-ring/50 absolute inset-y-0 right-0 grid w-11 place-items-center rounded-r-lg outline-none focus-visible:ring-3 disabled:pointer-events-none"
				>
					<CalendarIcon aria-hidden className="size-5" />
				</Popover.Trigger>
				<Popover.Portal>
					<Popover.Positioner
						className="z-50 outline-none"
						sideOffset={6}
						align="end"
					>
						<Popover.Popup
							aria-label="Calendário"
							className={cn(popupClass, "p-3")}
						>
							<Calendar
								selected={isCivilDate(value) ? value : null}
								min={min}
								max={max}
								onSelect={(date) => {
									onValueChange(date);
									setOpen(false);
								}}
							/>
						</Popover.Popup>
					</Popover.Positioner>
				</Popover.Portal>
			</Popover.Root>
		</div>
	);
}

const WEEKDAYS = [
	["D", "domingo"],
	["S", "segunda-feira"],
	["T", "terça-feira"],
	["Q", "quarta-feira"],
	["Q", "quinta-feira"],
	["S", "sexta-feira"],
	["S", "sábado"],
] as const;

const STEPS: Record<string, (date: string) => string> = {
	ArrowLeft: (date) => addDays(date, -1),
	ArrowRight: (date) => addDays(date, 1),
	ArrowUp: (date) => addDays(date, -7),
	ArrowDown: (date) => addDays(date, 7),
	PageUp: (date) => addMonths(date, -1),
	PageDown: (date) => addMonths(date, 1),
};

function Calendar({
	selected,
	min,
	max,
	onSelect,
}: {
	selected: string | null;
	min?: string | undefined;
	max?: string | undefined;
	onSelect: (date: string) => void;
}) {
	const today = todayInOffice();
	const [focused, setFocused] = useState(selected ?? today);
	const focusedDay = useRef<HTMLButtonElement>(null);
	const moveFocus = useRef(true);

	// biome-ignore lint/correctness/useExhaustiveDependencies: o foco segue o dia escolhido pelo teclado
	useEffect(() => {
		if (moveFocus.current) focusedDay.current?.focus();
		moveFocus.current = false;
	}, [focused]);

	function onKeyDown(event: KeyboardEvent) {
		const step = STEPS[event.key];
		if (!step) return;
		event.preventDefault();
		moveFocus.current = true;
		setFocused(step(focused));
	}

	return (
		<div>
			<div className="mb-2 flex items-center justify-between">
				<Button
					variant="ghost"
					size="icon"
					aria-label="Mês anterior"
					onClick={() => setFocused(addMonths(focused, -1))}
				>
					<ChevronLeftIcon aria-hidden />
				</Button>
				<p aria-live="polite" className="font-semibold first-letter:uppercase">
					{formatMonth(focused)}
				</p>
				<Button
					variant="ghost"
					size="icon"
					aria-label="Próximo mês"
					onClick={() => setFocused(addMonths(focused, 1))}
				>
					<ChevronRightIcon aria-hidden />
				</Button>
			</div>
			<table onKeyDown={onKeyDown}>
				<thead>
					<tr>
						{WEEKDAYS.map(([initial, name]) => (
							<th
								key={name}
								abbr={name}
								className="text-muted-foreground h-8 text-sm font-normal"
							>
								{initial}
							</th>
						))}
					</tr>
				</thead>
				<tbody>
					{monthGrid(focused).map((week) => (
						<tr key={week[0]}>
							{week.map((date) => (
								<td key={date} className="p-0">
									<button
										type="button"
										ref={date === focused ? focusedDay : null}
										tabIndex={date === focused ? 0 : -1}
										aria-label={formatCivilDateLong(date)}
										aria-current={date === today ? "date" : undefined}
										aria-pressed={date === selected}
										disabled={
											(min !== undefined && date < min) ||
											(max !== undefined && date > max)
										}
										onClick={() => onSelect(date)}
										className={cn(
											"hover:bg-accent focus-visible:ring-ring/50 grid size-10 place-items-center rounded-md tabular-nums outline-none focus-visible:ring-3 disabled:pointer-events-none disabled:opacity-40",
											date.slice(0, 7) !== focused.slice(0, 7) &&
												"text-muted-foreground",
											date === today &&
												"font-bold underline underline-offset-4",
											date === selected &&
												"bg-primary text-primary-foreground hover:bg-primary/90",
										)}
									>
										{Number(date.slice(8))}
									</button>
								</td>
							))}
						</tr>
					))}
				</tbody>
			</table>
		</div>
	);
}

export { DateField };
