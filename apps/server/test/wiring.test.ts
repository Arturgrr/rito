import { createPool } from "@rito/db";
import pino from "pino";
import { expect, test } from "vitest";
import { loadEnv } from "../src/env.ts";
import { composeModules } from "../src/modules.ts";
import { JobRuntime } from "../src/runtime/jobs.ts";

/**
 * O que cada módulo liga na subida. Uma rotina ou assinatura esquecida não quebra nada na hora: a
 * publicação só para de chegar. Mudou de propósito, confira a lista e atualize aqui.
 */
test("todas as rotinas, assinaturas, ferramentas e rotas estão ligadas", async () => {
	const databaseUrl = "postgres://nobody:nobody@127.0.0.1:1/none";
	const env = loadEnv({
		NODE_ENV: "test",
		PUBLIC_URL: "http://localhost:3001",
		DATABASE_URL: databaseUrl,
		BETTER_AUTH_SECRET: "test-secret-test-secret-test-secret-test",
	});
	const logger = pino({ level: "silent" });
	const pool = createPool(databaseUrl);
	const jobs = new JobRuntime({ databaseUrl, pool, logger });
	const { mounted } = composeModules({ env, pool, jobs, logger });
	const wiring = Object.fromEntries(
		mounted.map((module) => [
			module.name,
			{
				routes: Object.keys(module.routes ?? {}),
				tools: (module.agentTools ?? []).map(
					({ name, effect }) => `${effect}: ${name}`,
				),
				jobs: (module.jobs ?? []).map(
					({ name, cron }) => `${name}: ${cron ?? "por pedido"}`,
				),
				subscriptions: (module.subscriptions ?? []).map(
					({ event, handler }) => `${event.name} → ${handler}`,
				),
			},
		]),
	);
	expect(wiring).toMatchInlineSnapshot(`
		{
		  "cases": {
		    "jobs": [],
		    "routes": [
		      "clients",
		      "cases",
		    ],
		    "subscriptions": [],
		    "tools": [
		      "read: search_clients",
		      "read: get_client",
		      "read: search_cases",
		      "read: get_case",
		      "read: list_case_movements",
		      "draft: add_case_note",
		    ],
		  },
		  "docket": {
		    "jobs": [
		      "recheck-cases: */15 * * * *",
		      "schedule-sync: */15 * * * *",
		      "sync-djen-target: por pedido",
		      "sync-datajud-target: por pedido",
		      "sync-watchdog: 7,22,37,52 * * * *",
		    ],
		    "routes": [
		      "deadlines",
		      "courts",
		      "agenda",
		    ],
		    "subscriptions": [
		      "courts.notice_received → propose-deadlines",
		      "courts.notice_changed → apply-notice-change",
		      "courts.notice_handled → follow-notice-handled",
		      "cases.proceeding_registered → link-proceeding",
		      "courts.notice_linked → follow-notice-link",
		      "identity.oab_registration_added → sync-new-oab",
		      "cases.proceeding_registered → link-and-sync-proceeding",
		    ],
		    "tools": [
		      "read: list_deadlines",
		      "read: get_deadline",
		      "read: calculate_deadline",
		      "draft: propose_deadline",
		      "draft: add_task",
		      "read: list_court_notices",
		      "read: get_court_notice",
		      "read: get_sync_status",
		      "read: list_appointments",
		      "draft: propose_appointment",
		    ],
		  },
		  "documents": {
		    "jobs": [
		      "purge-deleted-files: 15 3 * * *",
		    ],
		    "routes": [
		      "documents",
		    ],
		    "subscriptions": [],
		    "tools": [
		      "read: list_documents",
		      "read: get_document",
		      "read: list_document_templates",
		      "draft: create_document_draft",
		      "draft: add_document_version",
		    ],
		  },
		  "finance": {
		    "jobs": [
		      "extend-monthly-agreements: 20 3 * * *",
		    ],
		    "routes": [
		      "finance",
		    ],
		    "subscriptions": [],
		    "tools": [
		      "read: get_finance_summary",
		      "read: list_receivables",
		      "read: list_payments",
		      "read: list_expenses",
		      "read: list_fee_agreements",
		    ],
		  },
		  "identity": {
		    "jobs": [],
		    "routes": [
		      "identity",
		      "audit",
		    ],
		    "subscriptions": [
		      "audit.entry_recorded → store-entry",
		    ],
		    "tools": [],
		  },
		  "notifications": {
		    "jobs": [
		      "remind-deadlines: */30 7-21 * * *",
		      "remind-appointments: */10 * * * *",
		      "check-failed-tasks: */15 * * * *",
		      "send-daily-digest: 0,20,40 7-11 * * *",
		      "deliver-notifications: */5 * * * *",
		    ],
		    "routes": [
		      "notifications",
		    ],
		    "subscriptions": [
		      "courts.notice_received → alert-notice-received",
		      "courts.notice_changed → alert-notice-changed",
		      "deadlines.deadline_proposed → alert-deadline-proposed",
		      "deadlines.deadline_changed → refresh-deadline-changed",
		      "deadlines.deadline_confirmed → settle-deadline-confirmed",
		      "deadlines.deadline_completed → settle-deadline-completed",
		      "agenda.appointment_proposed → alert-appointment-proposed",
		      "agenda.appointment_scheduled → alert-appointment-scheduled",
		      "agenda.appointment_cancelled → alert-appointment-cancelled",
		      "courts.sync_failing → alert-sync-failing",
		      "courts.sync_recovered → alert-sync-recovered",
		      "cases.movements_added → alert-movements-added",
		      "documents.agent_draft_created → alert-agent-draft-created",
		      "documents.document_reviewed → settle-document-reviewed",
		      "courts.notice_handled → settle-notice-handled",
		    ],
		    "tools": [],
		  },
		}
	`);
});
