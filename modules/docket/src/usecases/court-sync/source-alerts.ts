import { syncFailing, syncRecovered } from "@rito/contracts";
import type { UnitOfWork } from "@rito/db";
import type { RequestContext } from "@rito/module-kit";
import {
	type AlertCause,
	SourceAlertRepository,
} from "../../repositories/source-alert-repository.ts";
import {
	ALERT_AFTER_MS,
	type SourceStatus,
	sourceLabel,
} from "./sync-status.ts";

/** Enquanto a falha durar, a pessoa é lembrada uma vez por dia. */
const REMINDER_MS = 24 * 3_600_000;

/**
 * Avisa quando um motivo passa da tolerância, quando ele piora (o dobro de alvos) e uma vez por dia enquanto
 * dura. Um aviso só por vez, com o motivo mais grave na frente, e outro quando tudo voltou.
 */
export async function updateSourceAlerts(
	ctx: RequestContext,
	{ tx, publish }: UnitOfWork,
	status: SourceStatus,
	now: Date,
): Promise<void> {
	const { source, causes } = status;
	const alerts = new SourceAlertRepository(tx);
	const rows = await alerts.lockBySource(source);
	if (status.settled) {
		if (rows.length === 0) return;
		await alerts.deleteBySource(source);
		if (rows.some((row) => row.notifiedAt)) {
			await publish(syncRecovered, { source });
		}
		return;
	}
	const total = causes.some(({ cause }) => cause === "all");
	// Dentro de uma queda total, a falha de cada parte não é novidade nem se encerra.
	const covered = (cause: AlertCause) =>
		total && (cause === "oab" || cause === "partial");
	const current = causes.filter(({ cause }) => !covered(cause));
	const totalEndedAt = rows.find(({ cause }) => cause === "all")?.endedAt;

	const ringing: { cause: AlertCause; since: Date; news: boolean }[] = [];
	for (const { cause, since: seenSince, alarmsAt } of current) {
		const row = rows.find((candidate) => candidate.cause === cause);
		const open = row && !row.endedAt ? row : null;
		// Falha ao listar não guarda desde quando; quem sabe é o registro do aviso.
		const since = cause === "unlisted" && open ? open.since : seenSince;
		const delay = since.getTime() - seenSince.getTime();
		const affected = alarmsAt.filter((at) => {
			// Depois de uma queda total, cada alvo ganha tempo para voltar antes de virar aviso novo.
			const from = totalEndedAt
				? Math.max(
						at.getTime(),
						totalEndedAt.getTime() + ALERT_AFTER_MS[source],
					)
				: at.getTime();
			return now.getTime() >= from + delay;
		}).length;
		const news =
			affected > 0 && (!open?.notifiedAt || affected >= 2 * open.affected);
		if (affected > 0) ringing.push({ cause, since, news });
		await alerts.save(
			{ tenantId: ctx.tenantId, source, cause },
			{
				since,
				endedAt: null,
				affected: news || !open ? affected : open.affected,
				notifiedAt: news ? now : (open?.notifiedAt ?? null),
			},
		);
	}
	for (const row of rows) {
		const gone =
			!covered(row.cause) && !current.some(({ cause }) => cause === row.cause);
		if (gone && !row.endedAt) await alerts.markEnded(row.id, now);
	}

	const lastNotified = Math.max(
		0,
		...rows.map((row) => row.notifiedAt?.getTime() ?? 0),
	);
	const reminder = now.getTime() - lastNotified >= REMINDER_MS;
	const reason =
		ringing.find(({ news }) => news) ?? (reminder ? ringing[0] : undefined);
	if (!reason) return;
	await alerts.markNotified(source, reason.cause, now);
	await publish(syncFailing, {
		source,
		since: reason.since.toISOString(),
		detail:
			`${headline(reason.cause, sourceLabel(source))} ${status.detail ?? ""}`.trim(),
	});
}

function headline(cause: AlertCause, source: string): string {
	const text: Record<AlertCause, string> = {
		all: `Nenhuma consulta ao ${source} está funcionando.`,
		oab: `A consulta pela OAB no ${source} está com falha: pode faltar publicação.`,
		unlisted: "O Rito não conseguiu abrir a lista do que consultar.",
		partial: `Parte dos processos está com a consulta incompleta no ${source}.`,
		to_check: `Há registro do ${source} para conferir à mão.`,
	};
	return text[cause];
}
