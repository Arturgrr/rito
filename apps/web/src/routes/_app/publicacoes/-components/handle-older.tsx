import { Button } from "@rito/ui/components/button";
import { DateField } from "@rito/ui/components/date-field";
import {
	Dialog,
	DialogClose,
	DialogContent,
	DialogFooter,
	DialogTrigger,
} from "@rito/ui/components/dialog";
import { Field } from "@rito/ui/components/field";
import { Notice } from "@rito/ui/components/notice";
import { addDays, isCivilDate } from "@rito/ui/lib/civil-date";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { ErrorNotice } from "@/components/error-notice.tsx";
import { api, unwrap } from "@/lib/api.ts";
import { formatCivilDate, todayInOffice } from "@/lib/format.ts";
import { useDecision } from "@/lib/use-decision.ts";
import { deadlinesOfNoticesQuery } from "../../prazos/-queries.ts";
import {
	DEFAULT_CHOICE,
	pickUnconfirmed,
	refreshDeadlinesSoon,
	toDismiss,
} from "../-handling.ts";
import {
	noticesKey,
	olderNoticesQuery,
	waitingNoticesQuery,
} from "../-queries.ts";
import { DismissFields } from "./dismiss-fields.tsx";

/** A API recusa mais novas que isto: essas precisam ser lidas uma a uma. */
const MIN_AGE_DAYS = 5;
/** Até aqui, abrir uma por uma é rápido e mais seguro. */
const MANY = 10;

/** Para o primeiro dia, quando o Rito traz meses de publicações que o escritório já resolveu. */
export function HandleOlder() {
	const [open, setOpen] = useState(false);
	const latest = addDays(todayInOffice(), -MIN_AGE_DAYS);
	const { data } = useQuery(olderNoticesQuery(latest));
	// Aberta, a janela fica: a lista pode ter mudado, e a pessoa precisa ver o aviso.
	if (!open && (!data || data.count <= MANY)) return null;
	return (
		<Notice
			tone="info"
			title={`${data?.count ?? 0} publicações com ${MIN_AGE_DAYS} dias ou mais esperando decisão`}
		>
			<p>Se você já cuidou delas fora do Rito, marque todas de uma vez.</p>
			<Dialog open={open} onOpenChange={setOpen}>
				<DialogTrigger
					render={<Button variant="outline">Já resolvi as antigas</Button>}
				/>
				<DialogContent
					title="Já resolvi as antigas"
					description="Marca como tratadas as publicações até a data que você escolher. Vale só no Rito: não registra ciência no tribunal."
				>
					<OlderForm latest={latest} onDone={() => setOpen(false)} />
				</DialogContent>
			</Dialog>
		</Notice>
	);
}

function OlderForm({ latest, onDone }: { latest: string; onDone: () => void }) {
	const [through, setThrough] = useState("");
	const [choice, setChoice] = useState(DEFAULT_CHOICE);
	const [changed, setChanged] = useState(false);
	const [pending, setPending] = useState(false);
	const decide = useDecision(noticesKey);
	const queryClient = useQueryClient();
	const tooRecent = isCivilDate(through) && through > latest;
	const date = isCivilDate(through) && !tooRecent ? through : null;
	const preview = useQuery(olderNoticesQuery(date));
	const first = preview.data?.firstAvailableOn;
	const waiting = useQuery(waitingNoticesQuery);
	const deadlines = useQuery({
		...deadlinesOfNoticesQuery(first ?? latest),
		enabled: Boolean(first),
	});

	const unreadable = waiting.isError || deadlines.isError;
	const affected = new Set(
		waiting.data?.flatMap(({ id, availableOn }) =>
			date && availableOn <= date ? id : [],
		),
	);
	const unconfirmed = pickUnconfirmed(
		unreadable
			? []
			: (deadlines.data?.filter(
					({ noticeId }) => noticeId !== null && affected.has(noticeId),
				) ?? []),
	);
	const loading =
		preview.isFetching ||
		(!unreadable && (waiting.isFetching || deadlines.isFetching));
	const count = preview.isError ? 0 : (preview.data?.count ?? 0);

	async function submit() {
		if (!date || !preview.data) return;
		const { fingerprint } = preview.data;
		setPending(true);
		setChanged(false);
		try {
			const done = await decide(
				() =>
					unwrap(
						api.POST("/courts/notices/handle-older", {
							body: {
								availableThrough: date,
								fingerprint,
								dismiss: toDismiss(choice, unconfirmed),
							},
						}),
					),
				count === 1
					? "1 publicação marcada como tratada."
					: `${count} publicações marcadas como tratadas.`,
			);
			refreshDeadlinesSoon(queryClient);
			if (done) onDone();
			else setChanged(true);
		} catch {
			// Já avisado por `useDecision`. A janela aberta permite tentar de novo.
		} finally {
			setPending(false);
		}
	}

	return (
		<>
			<Field
				label="Disponibilizadas até"
				hint={`No máximo ${formatCivilDate(latest)}. As mais novas, abra uma a uma.`}
				error={tooRecent ? "Escolha uma data mais antiga." : undefined}
			>
				<DateField
					value={through}
					onValueChange={(value) => {
						setThrough(value);
						setChanged(false);
					}}
					max={latest}
				/>
			</Field>
			{changed && (
				<Notice tone="danger" title="A lista mudou, e nada foi marcado">
					<p>Confira os números abaixo de novo antes de marcar.</p>
				</Notice>
			)}
			{preview.isError ? (
				<ErrorNotice error={preview.error} />
			) : (
				date &&
				(loading ? (
					<p role="status" className="text-muted-foreground">
						Contando…
					</p>
				) : (
					preview.data && <Found {...preview.data} />
				))
			)}
			{unreadable && count > 0 && (
				<Notice tone="warning">
					Não deu para conferir os prazos destas publicações. Nenhum será
					dispensado junto.
				</Notice>
			)}
			{count > 0 && !loading && (
				<DismissFields
					unconfirmed={unconfirmed}
					choice={choice}
					onChange={setChoice}
					showOrigin
				/>
			)}
			<DialogFooter>
				<DialogClose
					disabled={pending}
					render={<Button variant="outline">Cancelar</Button>}
				/>
				<Button
					disabled={count === 0 || loading}
					pending={pending}
					onClick={submit}
				>
					{count === 0 || loading
						? "Marcar como tratadas"
						: count === 1
							? "Marcar 1 como tratada"
							: `Marcar ${count} como tratadas`}
				</Button>
			</DialogFooter>
		</>
	);
}

function Found({
	count,
	firstAvailableOn,
	lastAvailableOn,
}: {
	count: number;
	firstAvailableOn: string | null;
	lastAvailableOn: string | null;
}) {
	if (!firstAvailableOn || !lastAvailableOn) {
		return <p>Nenhuma publicação esperando decisão até essa data.</p>;
	}
	return (
		<p className="tabular-nums">
			<strong className="font-semibold">
				{count === 1 ? "1 publicação" : `${count} publicações`}
			</strong>
			{firstAvailableOn === lastAvailableOn
				? `, disponibilizada${count === 1 ? "" : "s"} em ${formatCivilDate(firstAvailableOn)}.`
				: `, disponibilizadas de ${formatCivilDate(firstAvailableOn)} a ${formatCivilDate(lastAvailableOn)}.`}
		</p>
	);
}
