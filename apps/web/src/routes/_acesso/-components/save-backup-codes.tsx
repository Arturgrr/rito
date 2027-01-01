import { Button } from "@rito/ui/components/button";
import { CheckboxLabel } from "@rito/ui/components/checkbox";
import { useState } from "react";
import { BackupCodes } from "@/components/backup-codes.tsx";
import { AccessHeader } from "./access-header.tsx";

export function SaveBackupCodes({
	codes,
	onDone,
}: {
	codes: string[];
	onDone: () => Promise<void>;
}) {
	const [saved, setSaved] = useState(false);
	return (
		<>
			<AccessHeader title="Guarde seus códigos reserva">
				Pronto, a verificação em duas etapas está ativa. Falta só isto.
			</AccessHeader>
			<BackupCodes codes={codes} />
			<div className="mt-5 space-y-4">
				<CheckboxLabel checked={saved} onCheckedChange={setSaved}>
					Já guardei os códigos em lugar seguro
				</CheckboxLabel>
				<Button className="w-full" disabled={!saved} onClick={onDone}>
					Continuar
				</Button>
			</div>
		</>
	);
}
