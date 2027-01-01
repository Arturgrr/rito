import { Button } from "@rito/ui/components/button";
import { ConfirmAction } from "@rito/ui/components/confirm-action";
import { Notice } from "@rito/ui/components/notice";
import { useState } from "react";
import { DiffView } from "./-diff-view.tsx";

/** Alguém salvou enquanto a pessoa escrevia. Nada é trocado nem perdido sem ela escolher. */
export function NewerText({
	title,
	description,
	mine,
	theirs,
	dirty,
	openLabel,
	saveLabel,
	saving,
	onOpenTheirs,
	onSaveMine,
}: {
	title: string;
	description: string;
	mine: string;
	theirs: string;
	dirty: boolean;
	openLabel: string;
	saveLabel: string;
	saving: boolean;
	onOpenTheirs: () => void;
	onSaveMine: () => void;
}) {
	const [comparing, setComparing] = useState(false);
	return (
		<Notice tone="warning" title={title}>
			<p>{description}</p>
			{!dirty ? (
				<Button variant="outline" onClick={onOpenTheirs}>
					{openLabel}
				</Button>
			) : (
				<div className="flex flex-wrap gap-3">
					<Button
						variant="outline"
						aria-expanded={comparing}
						onClick={() => setComparing((open) => !open)}
					>
						{comparing ? "Esconder a comparação" : "Comparar com o meu texto"}
					</Button>
					<Button variant="outline" pending={saving} onClick={onSaveMine}>
						{saveLabel}
					</Button>
					<ConfirmAction
						trigger={<Button variant="outline">{openLabel}</Button>}
						title="Descartar o que você escreveu?"
						description="O seu texto que não foi salvo será perdido."
						confirmLabel="Descartar o meu texto"
						destructive
						onConfirm={async () => onOpenTheirs()}
					/>
				</div>
			)}
			{dirty && comparing && (
				<DiffView
					before={theirs}
					after={mine}
					removed="só existe no texto salvo"
					added="só existe no seu"
				/>
			)}
		</Notice>
	);
}
