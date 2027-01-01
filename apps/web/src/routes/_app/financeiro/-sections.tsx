import { Button } from "@rito/ui/components/button";
import { PageHeader } from "@rito/ui/components/page-header";
import { tabClass, tabListClass } from "@rito/ui/components/tabs";
import { addMonths, formatMonth } from "@rito/ui/lib/civil-date";
import { cn } from "@rito/ui/lib/utils";
import { Link } from "@tanstack/react-router";
import { ChevronLeftIcon, ChevronRightIcon } from "lucide-react";
import type { ReactNode } from "react";
import { z } from "zod";
import { todayInOffice } from "@/lib/format.ts";
import { useCurrentTab } from "@/lib/use-current-tab.ts";

const SECTIONS = [
	{ to: "/financeiro", label: "A receber" },
	{ to: "/financeiro/contratos", label: "Contratos" },
	{ to: "/financeiro/recebidos", label: "Recebidos" },
	{ to: "/financeiro/despesas", label: "Despesas" },
] as const;

export function FinanceHeader({ action }: { action?: ReactNode }) {
	const tabs = useCurrentTab();
	return (
		<>
			<PageHeader title="Financeiro" actions={action} className="min-h-11" />
			<nav
				aria-label="Financeiro"
				ref={tabs}
				className={cn(tabListClass, "mb-6")}
			>
				{SECTIONS.map(({ to, label }) => (
					<Link
						key={to}
						to={to}
						activeOptions={{ exact: true, includeSearch: false }}
						className={cn(
							tabClass,
							"aria-[current=page]:border-primary aria-[current=page]:text-foreground",
						)}
					>
						{label}
					</Link>
				))}
			</nav>
		</>
	);
}

/** `AAAA-MM` na URL. Sem ele, o mês atual. */
export const monthParam = z
	.string()
	.regex(/^20\d{2}-(0[1-9]|1[0-2])$/)
	.optional()
	.catch(undefined);

export const thisMonth = () => todayInOffice().slice(0, 7);

export function MonthNavigator({
	month,
	onMonthChange,
}: {
	month: string;
	/** `undefined` é o mês atual, que não precisa ficar no endereço. */
	onMonthChange: (month: string | undefined) => void;
}) {
	const current = thisMonth();
	const go = (months: number) => {
		const next = addMonths(`${month}-01`, months).slice(0, 7);
		onMonthChange(next === current ? undefined : next);
	};
	return (
		<div className="flex flex-wrap items-center gap-x-2 gap-y-1">
			<Button
				variant="outline"
				size="icon"
				aria-label="Mês anterior"
				onClick={() => go(-1)}
			>
				<ChevronLeftIcon aria-hidden />
			</Button>
			<h2
				aria-live="polite"
				className="min-w-44 text-center text-lg font-semibold first-letter:uppercase"
			>
				{formatMonth(`${month}-01`)}
			</h2>
			<Button
				variant="outline"
				size="icon"
				aria-label="Próximo mês"
				onClick={() => go(1)}
			>
				<ChevronRightIcon aria-hidden />
			</Button>
			{month !== current && (
				<Button variant="ghost" onClick={() => onMonthChange(undefined)}>
					Voltar ao mês atual
				</Button>
			)}
		</div>
	);
}
