import type { Transaction } from "@rito/db";
import {
	AppError,
	assertHuman,
	assertNotAgent,
	type CivilDate,
	notFound,
	type RequestContext,
} from "@rito/module-kit";
import { and, asc, count, desc, eq, gt, inArray, max, sql } from "drizzle-orm";
import { agreements, installments, payments } from "../persistence/schema.ts";
import { installmentView, openWhere, overdueWhere } from "./installments.ts";
import {
	centsFromSql,
	formatBasisPoints,
	formatCents,
	percentOf,
	splitCents,
} from "./money.ts";
import { addMonths, assertPlausible, formatDate } from "./months.ts";
import type { Shared } from "./shared.ts";

type Agreement = typeof agreements.$inferSelect;
type NewInstallment = Pick<
	typeof installments.$inferInsert,
	"number" | "label" | "amountCents" | "dueOn"
>;

/** Meses de parcela mantidos à frente em contrato mensal, para o "previsto" do ano aparecer. */
const MONTHS_AHEAD = 12;

export type FeeTerms =
	| { kind: "fixed"; amountCents: number; dueOn: CivilDate }
	| {
			kind: "installments";
			/** Total do contrato, não de cada parcela. */
			amountCents: number;
			count: number;
			firstDueOn: CivilDate;
	  }
	| { kind: "success_fee"; successFeeBps: number }
	| {
			kind: "monthly";
			/** Valor de cada mês. */
			amountCents: number;
			firstDueOn: CivilDate;
			endsOn: CivilDate | null;
	  };

export interface NewAgreement {
	clientId: string;
	caseId: string | null;
	description: string;
	notes: string | null;
	terms: FeeTerms;
}

export function createAgreements(shared: Shared) {
	const { db } = shared;

	async function get(ctx: RequestContext, id: string) {
		assertNotAgent(ctx, "agreement.get");
		const today = shared.today();
		const found = await db.run(ctx, async ({ tx }) => {
			const [agreement] = await tx
				.select()
				.from(agreements)
				.where(eq(agreements.id, id));
			if (!agreement) throw notFound("Contrato de honorários");
			const parts = await tx
				.select()
				.from(installments)
				.where(eq(installments.agreementId, id))
				.orderBy(asc(installments.dueOn), asc(installments.number));
			const received = await tx
				.select()
				.from(payments)
				.where(
					inArray(
						payments.installmentId,
						parts.map((part) => part.id),
					),
				)
				.orderBy(asc(payments.receivedOn), asc(payments.id));
			return { agreement, parts, received };
		});
		const [named] = await shared.withNames(ctx, [found.agreement]);
		if (!named) throw notFound("Contrato de honorários");
		return {
			...agreementView(named),
			installments: found.parts.map((part) => ({
				...installmentView(part, found.agreement, today),
				payments: found.received
					.filter((payment) => payment.installmentId === part.id)
					.map((payment) => ({
						id: payment.id,
						amountCents: payment.amountCents,
						receivedOn: payment.receivedOn,
						method: payment.method,
						notes: payment.notes,
						reversedAt: payment.reversedAt?.toISOString() ?? null,
						reversalReason: payment.reversalReason,
					})),
			})),
		};
	}

	/** Trava o contrato: encerrar e gerar parcela não podem acontecer ao mesmo tempo. */
	async function lockActive(tx: Transaction, id: string): Promise<Agreement> {
		const [row] = await tx
			.select()
			.from(agreements)
			.where(eq(agreements.id, id))
			.for("update");
		if (!row) throw notFound("Contrato de honorários");
		if (row.status !== "active") {
			throw new AppError("conflict", "Este contrato já foi encerrado.");
		}
		return row;
	}

	async function generateMonthly(
		tx: Transaction,
		agreement: Agreement,
		through: CivilDate,
	): Promise<void> {
		const { amountCents, firstDueOn, endsOn, tenantId, id } = agreement;
		if (agreement.kind !== "monthly" || !amountCents || !firstDueOn) return;
		const limit = endsOn && endsOn < through ? endsOn : through;
		const parts: NewInstallment[] = [];
		for (let index = 0; ; index += 1) {
			const dueOn = addMonths(firstDueOn, index);
			if (dueOn > limit) break;
			parts.push({
				number: index + 1,
				label: `${dueOn.slice(5, 7)}/${dueOn.slice(0, 4)}`,
				amountCents,
				dueOn,
			});
		}
		if (parts.length === 0) return;
		// O número é o mês do contrato: rodar de novo não duplica nem ressuscita parcela cancelada.
		await tx
			.insert(installments)
			.values(parts.map((part) => ({ ...part, tenantId, agreementId: id })))
			.onConflictDoNothing();
	}

	return {
		get,

		async list(
			ctx: RequestContext,
			filter: {
				clientId?: string;
				caseId?: string;
				status?: Agreement["status"];
				page: number;
				pageSize: number;
			},
		) {
			assertNotAgent(ctx, "agreement.list");
			const { page, pageSize } = filter;
			const today = shared.today();
			const where = and(
				filter.clientId ? eq(agreements.clientId, filter.clientId) : undefined,
				filter.caseId ? eq(agreements.caseId, filter.caseId) : undefined,
				filter.status ? eq(agreements.status, filter.status) : undefined,
			);
			const balance = sql`${installments.amountCents} - ${installments.paidCents}`;
			const { rows, total } = await db.run(ctx, async ({ tx }) => {
				const [counted] = await tx
					.select({ total: count() })
					.from(agreements)
					.where(where);
				const rows = await tx
					.select({
						agreement: agreements,
						paidCents: sql`coalesce(sum(${installments.paidCents}), 0)`.mapWith(
							centsFromSql,
						),
						openCents:
							sql`coalesce(sum(${balance}) filter (where ${openWhere()}), 0)`.mapWith(
								centsFromSql,
							),
						overdueCents:
							sql`coalesce(sum(${balance}) filter (where ${overdueWhere(today)}), 0)`.mapWith(
								centsFromSql,
							),
					})
					.from(agreements)
					.leftJoin(installments, eq(installments.agreementId, agreements.id))
					.where(where)
					.groupBy(agreements.id)
					.orderBy(desc(agreements.id))
					.limit(pageSize)
					.offset((page - 1) * pageSize);
				return { rows, total: counted?.total ?? 0 };
			});
			const named = await shared.withNames(
				ctx,
				rows.map(({ agreement, ...totals }) => ({ ...agreement, ...totals })),
			);
			return {
				items: named.map((row) => ({
					...agreementView(row),
					paidCents: row.paidCents,
					openCents: row.openCents,
					overdueCents: row.overdueCents,
				})),
				total,
				page,
				pageSize,
			};
		},

		async create(ctx: RequestContext, data: NewAgreement) {
			assertHuman(ctx, "agreement.create");
			const { terms, ...details } = data;
			const { columns, parts } = plan(terms, shared.today());
			await shared.checkLinks(ctx, data);
			const id = await db.run(ctx, async ({ tx, audit }) => {
				const [row] = await tx
					.insert(agreements)
					.values({
						...details,
						...columns,
						kind: terms.kind,
						tenantId: ctx.tenantId,
					})
					.returning();
				if (!row) throw new Error("agreement insert returned nothing");
				if (parts.length > 0) {
					await tx.insert(installments).values(
						parts.map((part) => ({
							...part,
							tenantId: ctx.tenantId,
							agreementId: row.id,
						})),
					);
				}
				await generateMonthly(tx, row, addMonths(shared.today(), MONTHS_AHEAD));
				await audit({
					action: "agreement.created",
					entityType: "agreement",
					entityId: row.id,
					summary: `Contrato de honorários criado: ${describeTerms(terms)}.`,
				});
				return row.id;
			});
			return get(ctx, id);
		},

		async edit(
			ctx: RequestContext,
			id: string,
			data: { description?: string; notes?: string | null },
		) {
			assertHuman(ctx, "agreement.edit");
			await db.run(ctx, async ({ tx, audit }) => {
				const rows = await tx
					.update(agreements)
					.set(data)
					.where(eq(agreements.id, id))
					.returning({ id: agreements.id });
				if (rows.length === 0) throw notFound("Contrato de honorários");
				await audit({
					action: "agreement.edited",
					entityType: "agreement",
					entityId: id,
					summary:
						"Descrição ou observação do contrato de honorários alterada.",
				});
			});
			return get(ctx, id);
		},

		/** Êxito não tem parcela até o cliente ganhar algo: uma pessoa informa a base e o Rito calcula. */
		async chargeSuccessFee(
			ctx: RequestContext,
			id: string,
			data: { baseCents: number; dueOn: CivilDate },
		) {
			assertHuman(ctx, "agreement.charge_success_fee");
			assertPlausible(data.dueOn, shared.today());
			await db.run(ctx, async ({ tx, audit }) => {
				const agreement = await lockActive(tx, id);
				if (!agreement.successFeeBps) {
					throw new AppError(
						"unprocessable",
						"Este contrato não tem honorários de êxito.",
					);
				}
				const amountCents = percentOf(data.baseCents, agreement.successFeeBps);
				if (amountCents === 0) {
					throw new AppError(
						"unprocessable",
						"O percentual sobre este valor dá menos de um centavo.",
					);
				}
				const [last] = await tx
					.select({ number: max(installments.number) })
					.from(installments)
					.where(eq(installments.agreementId, id));
				const label = `${formatBasisPoints(agreement.successFeeBps)} de ${formatCents(data.baseCents)}`;
				await tx.insert(installments).values({
					tenantId: ctx.tenantId,
					agreementId: id,
					number: (last?.number ?? 0) + 1,
					label,
					amountCents,
					dueOn: data.dueOn,
				});
				await audit({
					action: "agreement.success_fee_charged",
					entityType: "agreement",
					entityId: id,
					summary: `Honorários de êxito lançados: ${label}, ${formatCents(amountCents)}, vencimento ${formatDate(data.dueOn)}.`,
				});
			});
			return get(ctx, id);
		},

		/** O que venceu até `endsOn` continua devido; só as parcelas em aberto depois disso caem. */
		async close(
			ctx: RequestContext,
			id: string,
			data: { endsOn: CivilDate; reason: string | null },
		) {
			assertHuman(ctx, "agreement.close");
			const today = shared.today();
			const { endsOn } = data;
			assertPlausible(endsOn, today);
			if (endsOn > addMonths(today, MONTHS_AHEAD)) {
				throw new AppError(
					"invalid_input",
					"Encerre com no máximo um ano de antecedência.",
				);
			}
			await db.run(ctx, async ({ tx, audit }) => {
				const agreement = await lockActive(tx, id);
				await generateMonthly(tx, { ...agreement, endsOn }, endsOn);
				await tx
					.update(agreements)
					.set({ status: "closed", endsOn })
					.where(eq(agreements.id, id));
				const dropped = await tx
					.update(installments)
					.set({
						cancelledAt: shared.now(),
						cancelReason: data.reason ?? "Contrato encerrado",
					})
					.where(
						and(
							eq(installments.agreementId, id),
							gt(installments.dueOn, endsOn),
							openWhere(),
						),
					)
					.returning({ id: installments.id });
				await audit({
					action: "agreement.closed",
					entityType: "agreement",
					entityId: id,
					summary: `Contrato de honorários encerrado em ${formatDate(endsOn)}; ${dropped.length} parcela(s) futura(s) cancelada(s).`,
				});
			});
			return get(ctx, id);
		},

		/** Rotina diária: mantém as parcelas dos próximos meses criadas em cada contrato mensal ativo. */
		async extendMonthly(ctx: RequestContext): Promise<void> {
			assertNotAgent(ctx, "agreement.extend_monthly");
			const through = addMonths(shared.today(), MONTHS_AHEAD);
			const active = and(
				eq(agreements.kind, "monthly"),
				eq(agreements.status, "active"),
			);
			const rows = await db.run(ctx, ({ tx }) =>
				tx.select({ id: agreements.id }).from(agreements).where(active),
			);
			for (const { id } of rows) {
				await db.run(ctx, async ({ tx }) => {
					const [agreement] = await tx
						.select()
						.from(agreements)
						.where(and(eq(agreements.id, id), active))
						.for("update");
					if (agreement) await generateMonthly(tx, agreement, through);
				});
			}
		},
	};
}

function plan(terms: FeeTerms, today: CivilDate) {
	switch (terms.kind) {
		case "fixed": {
			const { amountCents, dueOn } = terms;
			assertPlausible(dueOn, today);
			return {
				columns: { amountCents, firstDueOn: dueOn },
				parts: [{ number: 1, label: null, amountCents, dueOn }],
			};
		}
		case "installments": {
			const { amountCents, count: size, firstDueOn } = terms;
			assertPlausible(firstDueOn, today);
			if (amountCents < size) {
				throw new AppError(
					"invalid_input",
					"O total é pequeno demais para tantas parcelas.",
				);
			}
			return {
				columns: { amountCents, firstDueOn },
				parts: splitCents(amountCents, size).map((part, index) => ({
					number: index + 1,
					label: `${index + 1}/${size}`,
					amountCents: part,
					dueOn: addMonths(firstDueOn, index),
				})),
			};
		}
		case "monthly": {
			const { amountCents, firstDueOn, endsOn } = terms;
			assertPlausible(firstDueOn, today);
			if (endsOn && endsOn < firstDueOn) {
				throw new AppError(
					"invalid_input",
					"O fim precisa ser depois do primeiro vencimento.",
				);
			}
			return { columns: { amountCents, firstDueOn, endsOn }, parts: [] };
		}
		case "success_fee":
			return { columns: { successFeeBps: terms.successFeeBps }, parts: [] };
	}
}

function describeTerms(terms: FeeTerms): string {
	switch (terms.kind) {
		case "fixed":
			return `valor fixo de ${formatCents(terms.amountCents)}`;
		case "installments":
			return `${formatCents(terms.amountCents)} em ${terms.count} parcelas`;
		case "monthly":
			return `${formatCents(terms.amountCents)} por mês`;
		case "success_fee":
			return `${formatBasisPoints(terms.successFeeBps)} de êxito`;
	}
}

function agreementView(
	row: Agreement & { clientName: string | null; caseTitle: string | null },
) {
	return {
		id: row.id,
		clientId: row.clientId,
		clientName: row.clientName,
		caseId: row.caseId,
		caseTitle: row.caseTitle,
		kind: row.kind,
		status: row.status,
		description: row.description,
		notes: row.notes,
		amountCents: row.amountCents,
		successFeeBps: row.successFeeBps,
		firstDueOn: row.firstDueOn,
		endsOn: row.endsOn,
	};
}
