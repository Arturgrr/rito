import type { agentDraftCreated } from "@rito/contracts";
import type { RequestContext } from "@rito/module-kit";
import { paths } from "../links.ts";
import { agentText } from "../text.ts";
import { instantState } from "./closures.ts";
import {
	type AlertDeps,
	type EventOf,
	reactToEvent,
} from "./react-to-event.ts";

export class AlertAgentDraftCreatedUseCase {
	readonly handler = "alert-agent-draft-created";
	readonly #deps: AlertDeps;

	constructor(deps: AlertDeps) {
		this.#deps = deps;
	}

	async execute(
		ctx: RequestContext,
		event: EventOf<typeof agentDraftCreated>,
	): Promise<void> {
		const { documentId, title } = event.payload;
		await reactToEvent(this.#deps, ctx, event, this.handler, {
			alert: {
				category: "document",
				dedupeKey: `document:${documentId}:agent_draft`,
				title: "Rascunho escrito por agente de IA espera revisão",
				body: agentText(title),
				outsideText: "Um rascunho escrito por agente de IA espera sua revisão.",
				path: paths.document(documentId),
				subject: {
					type: "document",
					id: documentId,
					state: instantState(event.occurredAt),
				},
			},
		});
	}
}
