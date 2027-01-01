import { Notice } from "@rito/ui/components/notice";
import { isCivilDate } from "@rito/ui/lib/civil-date";
import type { ReactNode } from "react";
import { LimitedList } from "@/components/limited-list.tsx";
import { formatCivilDate, formatMoney, todayInOffice } from "@/lib/format.ts";
import {
	formatPercent,
	parsePercent,
	planInstallments,
	toCents,
} from "../-money.ts";
import { type AgreementValues, parseCount } from "./-terms.ts";

/** O que vai ser cobrado, antes de salvar: contrato criado não muda de valor nem de número de parcelas. */
export function PlanPreview({ values }: { values: AgreementValues }) {
	return (
		<section aria-label="O que será cobrado" className="flex flex-col gap-5">
			<h2 className="text-lg font-semibold">O que será cobrado</h2>
			<Plan values={values} />
		</section>
	);
}

function Plan({
	values: { kind, amount, count, percent, firstDueOn, endsOn },
}: {
	values: AgreementValues;
}) {
	if (kind === "success_fee") {
		const basisPoints = parsePercent(percent);
		return basisPoints === null ? (
			<Waiting>Preencha o percentual.</Waiting>
		) : (
			<p>
				Nada agora. Quando o cliente ganhar, você informa o valor obtido e o
				Rito cobra {formatPercent(basisPoints)} dele.
			</p>
		);
	}
	const cents = toCents(amount);
	if (cents === null || !isCivilDate(firstDueOn)) {
		return <Waiting>Preencha o valor e o vencimento.</Waiting>;
	}
	const late = firstDueOn < todayInOffice() && (
		<Notice tone="warning">
			O primeiro vencimento já passou. O que venceu até hoje entra como
			atrasado.
		</Notice>
	);
	if (kind === "monthly") {
		return (
			<>
				<p>
					{formatMoney(cents)} por mês, a partir de{" "}
					{formatCivilDate(firstDueOn)}
					{endsOn
						? `, até ${formatCivilDate(endsOn)}`
						: ", sem data para acabar"}
					.
				</p>
				{late}
			</>
		);
	}
	if (kind === "fixed") {
		return (
			<>
				<p>
					{formatMoney(cents)} em {formatCivilDate(firstDueOn)}.
				</p>
				{late}
			</>
		);
	}
	const size = parseCount(count);
	if (size === null || cents < size) {
		return <Waiting>Preencha o número de parcelas.</Waiting>;
	}
	return (
		<>
			<LimitedList items={planInstallments(cents, size, firstDueOn)} limit={12}>
				{({ number, amountCents, dueOn }) => (
					<li
						key={number}
						className="flex justify-between gap-4 py-3.5 tabular-nums"
					>
						<span className="text-muted-foreground w-10">{number}ª</span>
						<span className="flex-1">{formatCivilDate(dueOn)}</span>
						<span>{formatMoney(amountCents)}</span>
					</li>
				)}
			</LimitedList>
			<p className="flex justify-between border-t pt-3.5 font-semibold tabular-nums">
				<span>Total</span>
				<span>{formatMoney(cents)}</span>
			</p>
			{late}
		</>
	);
}

function Waiting({ children }: { children: ReactNode }) {
	return <p className="text-muted-foreground">{children}</p>;
}
