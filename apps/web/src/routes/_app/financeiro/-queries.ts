import { addDays, addMonths } from "@rito/ui/lib/civil-date";
import { keepPreviousData, queryOptions } from "@tanstack/react-query";
import { allPages } from "@/lib/all-pages.ts";
import { api, unwrap } from "@/lib/api.ts";

/** Tudo do financeiro: um pagamento muda resumo, parcela, contrato e recebidos de uma vez. */
export const financeKey = ["finance"];

export const summaryQuery = (month: string) =>
	queryOptions({
		queryKey: [...financeKey, "summary", month],
		queryFn: ({ signal }) =>
			unwrap(
				api.GET("/finance/summary", { params: { query: { month } }, signal }),
			),
		placeholderData: keepPreviousData,
	});

/** Tudo que falta receber até o fim do mês. Inteiro, porque a soma e os grupos dependem da lista toda. */
export const receivablesQuery = (month: string) =>
	queryOptions({
		queryKey: [...financeKey, "receivables", month],
		queryFn: ({ signal }) =>
			allPages((page) =>
				unwrap(
					api.GET("/finance/installments", {
						params: {
							query: { status: "receivable", to: lastDayOf(month), ...page },
						},
						signal,
					}),
				),
			),
		placeholderData: keepPreviousData,
	});

export type Installment = Awaited<
	ReturnType<NonNullable<ReturnType<typeof receivablesQuery>["queryFn"]>>
>[number];

export const agreementsQuery = (filter: {
	page: number;
	status?: "active" | "closed" | undefined;
	clientId?: string | undefined;
}) =>
	queryOptions({
		queryKey: [...financeKey, "agreements", filter],
		queryFn: ({ signal }) =>
			unwrap(
				api.GET("/finance/agreements", { params: { query: filter }, signal }),
			),
		placeholderData: keepPreviousData,
	});

export const agreementQuery = (id: string) =>
	queryOptions({
		queryKey: [...financeKey, "agreement", id],
		queryFn: ({ signal }) =>
			unwrap(
				api.GET("/finance/agreements/{id}", {
					params: { path: { id } },
					signal,
				}),
			),
	});

export type Agreement = Awaited<
	ReturnType<NonNullable<ReturnType<typeof agreementQuery>["queryFn"]>>
>;
export type AgreementInstallment = Agreement["installments"][number];

/** O que encerrar nesse dia cancelaria. A conta é da API, a mesma que ela faz ao encerrar. */
export const closingPreviewQuery = (id: string, endsOn: string) =>
	queryOptions({
		// Fora de `financeKey`: encerrar relê o financeiro, e esta conta não existe para contrato encerrado.
		queryKey: ["closing-preview", id, endsOn],
		queryFn: ({ signal }) =>
			unwrap(
				api.GET("/finance/agreements/{id}/closing-preview", {
					params: { path: { id }, query: { endsOn } },
					signal,
				}),
			),
		staleTime: 0,
		// Nada de lista antiga enquanto busca: é por ela que a pessoa decide.
		gcTime: 0,
	});

interface EntriesFilter {
	page: number;
	/** Com cliente, a lista é de todos os meses: é a conta com aquela pessoa. */
	month: string;
	clientId?: string | undefined;
}

const entriesParams = ({ page, month, clientId }: EntriesFilter) =>
	clientId
		? { page, clientId }
		: { page, from: `${month}-01`, to: lastDayOf(month) };

export const paymentsQuery = (filter: EntriesFilter) =>
	queryOptions({
		queryKey: [...financeKey, "payments", entriesParams(filter)],
		queryFn: ({ signal }) =>
			unwrap(
				api.GET("/finance/payments", {
					params: { query: entriesParams(filter) },
					signal,
				}),
			),
		placeholderData: keepPreviousData,
	});

export const expensesQuery = (filter: EntriesFilter) =>
	queryOptions({
		queryKey: [...financeKey, "expenses", entriesParams(filter)],
		queryFn: ({ signal }) =>
			unwrap(
				api.GET("/finance/expenses", {
					params: { query: entriesParams(filter) },
					signal,
				}),
			),
		placeholderData: keepPreviousData,
	});

function lastDayOf(month: string): string {
	return addDays(addMonths(`${month}-01`, 1), -1);
}
