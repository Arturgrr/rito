import type { OutsideChannels } from "./channels.ts";

export class GetNotificationChannelsUseCase {
	readonly #available: OutsideChannels;

	constructor(deps: { available: OutsideChannels }) {
		this.#available = deps.available;
	}

	async execute(): Promise<OutsideChannels> {
		return this.#available;
	}
}
