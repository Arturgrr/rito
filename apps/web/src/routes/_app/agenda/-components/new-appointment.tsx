import type { ComboboxOption } from "@rito/ui/components/combobox";
import { Sheet, SheetContent, SheetTrigger } from "@rito/ui/components/sheet";
import { type ReactElement, useState } from "react";
import { todayInOffice } from "@/lib/format.ts";
import { newValues } from "../-appointment-values.ts";
import { AppointmentForm } from "./appointment-form.tsx";

export function NewAppointment({
	trigger,
	date,
	linkedCase,
}: {
	trigger: ReactElement;
	/** Dia já preenchido. Sem ele, hoje. */
	date?: string;
	linkedCase?: ComboboxOption;
}) {
	const [open, setOpen] = useState(false);
	return (
		<Sheet open={open} onOpenChange={setOpen}>
			<SheetTrigger render={trigger} />
			<SheetContent title="Novo compromisso">
				<AppointmentForm
					mode="create"
					initial={newValues({
						date: date ?? todayInOffice(),
						...(linkedCase ? { linkedCase } : {}),
					})}
					onDone={() => setOpen(false)}
					onCancel={() => setOpen(false)}
				/>
			</SheetContent>
		</Sheet>
	);
}
