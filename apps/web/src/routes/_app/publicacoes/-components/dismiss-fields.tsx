import { CheckboxLabel } from "@rito/ui/components/checkbox";
import { Notice } from "@rito/ui/components/notice";
import { LimitedList } from "@/components/limited-list.tsx";
import { formatCivilDate, todayInOffice } from "@/lib/format.ts";
import {
	describeDates,
	describeOrigin,
	mayBeRealDeadline,
} from "../../prazos/-dates.ts";
import type { Deadline } from "../../prazos/-queries.ts";
import type { DismissChoice, Unconfirmed } from "../-handling.ts";

/** Mostra pelo nome o que ninguém confirmou, e pergunta o que sai junto com a publicação. */
export function DismissFields({
	unconfirmed: { readings, suggestions },
	choice,
	onChange,
	showOrigin = false,
}: {
	unconfirmed: Unconfirmed;
	choice: DismissChoice;
	onChange: (choice: DismissChoice) => void;
	/** Com várias publicações de uma vez, o nome sozinho não diz de qual processo é. */
	showOrigin?: boolean;
}) {
	const today = todayInOffice();
	const possible = readings.filter(mayBeRealDeadline);
	const plain = readings.length - possible.length;
	const origin = (deadline: Deadline) =>
		showOrigin ? `. ${describeOrigin(deadline)}` : "";
	return (
		<>
			{readings.length > 0 && (
				<div className="space-y-2">
					<CheckboxLabel
						checked={choice.readings || choice.suggestions}
						disabled={choice.suggestions}
						onCheckedChange={(checked) =>
							onChange({ ...choice, readings: checked })
						}
					>
						{readings.length === 1
							? "Dispensar junto o lembrete de leitura"
							: `Dispensar junto os ${readings.length} lembretes de leitura`}
					</CheckboxLabel>
					{plain > 0 && (
						<p className="text-muted-foreground">
							{plain === 1
								? "1 só pedia para ler a publicação."
								: `${plain} só pediam para ler a publicação.`}
						</p>
					)}
					{possible.length > 0 && (
						<Notice
							tone="warning"
							title={
								readings.length === 1
									? "Pode ser prazo de verdade"
									: possible.length === 1
										? "1 pode ser prazo de verdade"
										: `${possible.length} podem ser prazos de verdade`
							}
						>
							<p>
								O Rito viu sinal de prazo no texto e não conseguiu calcular.
								Confira antes de dispensar.
							</p>
							<LimitedList items={possible} limit={5}>
								{(deadline) => (
									<li key={deadline.id} className="py-3.5 wrap-anywhere">
										{deadline.title}
										{origin(deadline)}
									</li>
								)}
							</LimitedList>
						</Notice>
					)}
				</div>
			)}
			{suggestions.length > 0 && (
				<div className="space-y-2">
					<p className="font-medium">
						{suggestions.length === 1
							? "1 prazo sugerido que ninguém confirmou"
							: `${suggestions.length} prazos sugeridos que ninguém confirmou`}
					</p>
					<div className="space-y-3.5 py-3.5">
						<LimitedList items={suggestions} limit={5}>
							{(deadline) => {
								const { date, when, later } = describeDates(deadline, today);
								return (
									<li key={deadline.id} className="py-3.5 wrap-anywhere">
										<span className="font-medium">{deadline.title}</span>,{" "}
										{when}, {formatCivilDate(date)}
										{later && ` (ou em ${formatCivilDate(later)})`}
										{origin(deadline)}
									</li>
								);
							}}
						</LimitedList>
					</div>
					<CheckboxLabel
						checked={choice.suggestions}
						onCheckedChange={(checked) =>
							onChange({ ...choice, suggestions: checked })
						}
					>
						{suggestions.length === 1
							? "Dispensar também este prazo"
							: "Dispensar também estes prazos"}
					</CheckboxLabel>
					{!choice.suggestions && (
						<p className="text-muted-foreground">
							Sem marcar,{" "}
							{suggestions.length === 1
								? "ele continua esperando"
								: "eles continuam esperando"}{" "}
							você confirmar.
						</p>
					)}
				</div>
			)}
		</>
	);
}
