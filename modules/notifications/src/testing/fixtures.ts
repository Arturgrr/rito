import type {
	AppointmentSummary,
	DeadlineSummary,
	SyncStatus,
} from "@rito/contracts";
import { expect } from "vitest";
import { generateVAPIDKeys } from "web-push";

export const SECRET_TITLE = "Contestação de João Sigiloso <script>";
export const DEVICE = {
	endpoint: "https://fcm.googleapis.com/fcm/send/aparelho-1",
	p256dh: generateVAPIDKeys().publicKey,
	auth: "b".repeat(22),
};

export function syncOk(): SyncStatus {
	return {
		source: "djen",
		status: "ok",
		lastSuccessAt: "2026-12-28T09:00:00Z",
		detail: null,
	};
}

export const deadline = (
	dueOn: string,
	overrides: Partial<DeadlineSummary> = {},
): DeadlineSummary => ({
	id: crypto.randomUUID(),
	title: SECRET_TITLE,
	status: "open",
	dueOn,
	earliestOn: dueOn,
	needsReading: false,
	caseId: null,
	noticeId: null,
	cnjNumber: null,
	warnings: [],
	...overrides,
});
/** Data única, como fica depois de uma pessoa confirmar. */
export function moveTo(item: DeadlineSummary, dueOn: string) {
	item.dueOn = dueOn;
	item.earliestOn = dueOn;
}
export const appointment = (
	startsAt: string,
	overrides: Partial<AppointmentSummary> = {},
): AppointmentSummary => ({
	id: crypto.randomUUID(),
	title: SECRET_TITLE,
	kind: "hearing",
	status: "scheduled",
	startsAt,
	endsAt: new Date(Date.parse(startsAt) + 3_600_000).toISOString(),
	location: "2ª Vara de Família",
	caseId: null,
	...overrides,
});
export const eventOf = (
	item: DeadlineSummary,
	noticeAvailableOn: string | null = null,
) => ({
	deadlineId: item.id,
	caseId: null,
	title: item.title,
	dueOn: item.dueOn,
	earliestOn: item.earliestOn,
	needsReading: item.needsReading,
	noticeAvailableOn,
});
export const changeOf = (
	item: DeadlineSummary,
	previousDueOn = item.dueOn,
	noticeAvailableOn: string | null = null,
) => ({
	...eventOf(item, noticeAvailableOn),
	status: item.status,
	previousDueOn,
});
export const appointmentEvent = (item: AppointmentSummary) => ({
	appointmentId: item.id,
	caseId: null,
	title: item.title,
	startsAt: item.startsAt,
});
export const notice = (availableOn = "2026-12-28") => ({
	noticeId: crypto.randomUUID(),
	courtCode: "TJMG",
	cnjNumber: "00000012320248130024",
	proceedingId: null,
	caseId: null,
	availableOn,
	publishedOn: "2026-12-29",
	kind: "Intimação",
	court: "2ª Vara de Família",
	text: `Fica intimado ${SECRET_TITLE}, CPF 111.444.777-35`,
	secret: false,
	republicationOf: null,
});

export const handledEvent = (noticeId: string) => ({
	noticeId,
	dismiss: "nothing",
});

export const reading = (
	date: string,
	overrides: Partial<DeadlineSummary> = {},
) => deadline(date, { status: "proposed", needsReading: true, ...overrides });

export function expectNothingRevealing(text: string) {
	for (const secret of [
		"João",
		"Sigiloso",
		"<script>",
		"111.444",
		"0000001",
		"Família",
	]) {
		expect(text).not.toContain(secret);
	}
}
