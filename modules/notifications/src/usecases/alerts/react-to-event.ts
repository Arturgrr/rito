import type { IdentityApi, Member } from "@rito/contracts";
import type { ModuleDb, Transaction } from "@rito/db";
import type {
	EventDefinition,
	EventEnvelope,
	RequestContext,
} from "@rito/module-kit";
import type { z } from "zod";
import type { RequestDeliveryUseCase } from "../deliveries/requestDelivery-usecase.ts";
import type { OutsideChannels } from "../preferences/channels.ts";
import { wasClosed } from "./closures.ts";
import { type Alert, raiseAlerts } from "./raise-alerts.ts";

export type EventOf<Definition extends EventDefinition> = EventEnvelope<
	z.output<Definition["schema"]>
>;

export interface AlertDeps {
	db: ModuleDb;
	identity: IdentityApi;
	available: OutsideChannels;
	requestDelivery: RequestDeliveryUseCase;
	now: () => Date;
}

/**
 * Cada evento tem sua fila, então podem chegar fora de ordem ("cumprido" antes de "proposto"). Por isso
 * quem cria aviso confere antes a situação atual, e quem encerra não depende de o aviso já existir.
 */
export async function reactToEvent(
	deps: AlertDeps,
	ctx: RequestContext,
	event: EventEnvelope,
	handler: string,
	reaction: {
		alert?: Alert | null;
		/** Encerra ou corrige os avisos anteriores, antes de gravar o novo. */
		settle?: (tx: Transaction) => Promise<void>;
		/** Outro aviso já cobre este assunto. */
		isCovered?: (tx: Transaction) => Promise<boolean>;
	},
): Promise<void> {
	const { alert, settle, isCovered } = reaction;
	const everyone = alert ? await requireMembers(deps.identity, ctx) : [];
	// Quem mexeu na própria agenda já sabe. Prazo e publicação avisam todo mundo, sem exceção.
	const author =
		alert?.category === "appointment" && event.actor.kind === "user"
			? event.actor.userId
			: null;
	const members = everyone.filter(({ userId }) => userId !== author);
	let queued = false;
	await deps.db.runOnce(ctx, event, handler, async ({ tx }) => {
		await settle?.(tx);
		if (
			alert &&
			!(await isCovered?.(tx)) &&
			!(await wasClosed(tx, alert.subject, event.occurredAt))
		) {
			queued = await raiseAlerts(tx, ctx, members, [alert], {
				available: deps.available,
				now: deps.now(),
			});
		}
	});
	if (queued) await deps.requestDelivery.execute(ctx);
}

/** Aviso sem ninguém para receber é falha, para o evento ser tentado de novo. */
export async function requireMembers(
	identity: IdentityApi,
	ctx: RequestContext,
): Promise<Member[]> {
	const members = await identity.listMembers(ctx);
	if (members.length === 0) {
		throw new Error("Escritório sem pessoas para avisar.");
	}
	return members;
}
