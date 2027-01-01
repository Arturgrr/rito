import type { Transaction } from "@rito/db";
import {
	and,
	asc,
	count,
	eq,
	gt,
	inArray,
	isNotNull,
	isNull,
	lt,
	ne,
	or,
	type SQL,
} from "drizzle-orm";
import { appointmentChanges, appointments } from "../database/schema/index.ts";

export type AppointmentRecord = typeof appointments.$inferSelect;
export type NewAppointment = typeof appointments.$inferInsert;
export type AppointmentChangeRecord = typeof appointmentChanges.$inferSelect;
export type NewAppointmentChange = typeof appointmentChanges.$inferInsert;

export interface AppointmentFilter {
	/** Tudo que ocupa algum momento do período. O fim é exclusivo. */
	period: { startsAt: Date; endsAt: Date };
	/** `pending` é o que ainda vai acontecer: proposta ou agendado. */
	status: AppointmentRecord["status"] | "not_cancelled" | "pending";
	caseId?: string | undefined;
	exceptId?: string | undefined;
}

/** De quais casos quem pergunta pode ver compromisso. O que não tem caso sempre aparece. */
export type AppointmentVisibility = "all" | { onlyCaseIds: readonly string[] };

export class AppointmentRepository {
	readonly #tx: Transaction;

	constructor(tx: Transaction) {
		this.#tx = tx;
	}

	async findById(
		id: string,
		options: { lock?: boolean } = {},
	): Promise<AppointmentRecord | undefined> {
		const query = this.#tx
			.select()
			.from(appointments)
			.where(eq(appointments.id, id));
		const [row] = await (options.lock ? query.for("update") : query);
		return row;
	}

	/** Casos citados nos compromissos do filtro, para perguntar quais podem ser vistos. */
	async listCaseIds(filter: AppointmentFilter): Promise<string[]> {
		const rows = await this.#tx
			.selectDistinct({ caseId: appointments.caseId })
			.from(appointments)
			.where(and(matches(filter), isNotNull(appointments.caseId)));
		return rows.flatMap(({ caseId }) => caseId ?? []);
	}

	async list(
		filter: AppointmentFilter,
		visibility: AppointmentVisibility,
		page: { page: number; pageSize: number },
	): Promise<{ rows: AppointmentRecord[]; total: number }> {
		const where = and(matches(filter), visibleTo(visibility));
		const [counted] = await this.#tx
			.select({ total: count() })
			.from(appointments)
			.where(where);
		const rows = await this.#tx
			.select()
			.from(appointments)
			.where(where)
			.orderBy(asc(appointments.startsAt), asc(appointments.id))
			.limit(page.pageSize)
			.offset((page.page - 1) * page.pageSize);
		return { rows, total: counted?.total ?? 0 };
	}

	/** Sem paginação: `limit` corta a lista sem dizer quantos ficaram de fora. */
	async listAll(
		filter: AppointmentFilter,
		visibility: AppointmentVisibility,
		options: { limit?: number } = {},
	): Promise<AppointmentRecord[]> {
		const query = this.#tx
			.select()
			.from(appointments)
			.where(and(matches(filter), visibleTo(visibility)))
			.orderBy(asc(appointments.startsAt), asc(appointments.id));
		return options.limit === undefined ? query : query.limit(options.limit);
	}

	async create(appointment: NewAppointment): Promise<AppointmentRecord> {
		const [row] = await this.#tx
			.insert(appointments)
			.values(appointment)
			.returning();
		if (!row) throw new Error("appointment insert returned nothing");
		return row;
	}

	async update(
		id: string,
		patch: Partial<NewAppointment>,
	): Promise<AppointmentRecord | undefined> {
		const [row] = await this.#tx
			.update(appointments)
			.set(patch)
			.where(eq(appointments.id, id))
			.returning();
		return row;
	}

	async listChanges(appointmentId: string): Promise<AppointmentChangeRecord[]> {
		return this.#tx
			.select()
			.from(appointmentChanges)
			.where(eq(appointmentChanges.appointmentId, appointmentId))
			.orderBy(asc(appointmentChanges.id));
	}

	async addChange(change: NewAppointmentChange): Promise<void> {
		await this.#tx.insert(appointmentChanges).values(change);
	}
}

function matches(filter: AppointmentFilter): SQL | undefined {
	return and(
		lt(appointments.startsAt, filter.period.endsAt),
		gt(appointments.endsAt, filter.period.startsAt),
		filter.exceptId ? ne(appointments.id, filter.exceptId) : undefined,
		filter.caseId ? eq(appointments.caseId, filter.caseId) : undefined,
		hasStatus(filter.status),
	);
}

function hasStatus(status: AppointmentFilter["status"]): SQL {
	if (status === "not_cancelled") return ne(appointments.status, "cancelled");
	if (status === "pending") {
		return inArray(appointments.status, ["proposed", "scheduled"]);
	}
	return eq(appointments.status, status);
}

function visibleTo(visibility: AppointmentVisibility): SQL | undefined {
	if (visibility === "all") return undefined;
	return or(
		isNull(appointments.caseId),
		inArray(appointments.caseId, [...visibility.onlyCaseIds]),
	);
}
