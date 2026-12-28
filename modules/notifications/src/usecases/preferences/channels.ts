import type {
	PreferenceCategory,
	PreferenceRepository,
} from "../../repositories/preference-repository.ts";

export interface Channels {
	inApp: boolean;
	email: boolean;
	push: boolean;
}

/** Os canais que o servidor tem configurados. */
export interface OutsideChannels {
	email: boolean;
	push: boolean;
}

const EVERYWHERE = { inApp: true, email: true, push: true };
const ONLY_IN_APP = { inApp: true, email: false, push: false };
const DEFAULTS: Record<PreferenceCategory, Channels> = {
	deadline: EVERYWHERE,
	notice: EVERYWHERE,
	court_sync: EVERYWHERE,
	appointment: EVERYWHERE,
	document: ONLY_IN_APP,
	movement: ONLY_IN_APP,
	system: ONLY_IN_APP,
	digest: { inApp: false, email: true, push: false },
};
/** O aviso na tela destes não pode ser desligado: perder um causa dano. */
export const LOCKED: ReadonlySet<PreferenceCategory> = new Set([
	"deadline",
	"notice",
	"court_sync",
	"appointment",
	"system",
]);

export type ChannelLookup = (
	userId: string,
	category: PreferenceCategory,
) => Channels;

/** Preferências de várias pessoas de uma vez; quem nunca mexeu fica com o padrão. */
export async function loadChannels(
	preferences: PreferenceRepository,
	userIds: readonly string[],
): Promise<ChannelLookup> {
	const rows =
		userIds.length === 0 ? [] : await preferences.findByUsers(userIds);
	const saved = new Map(
		rows.map((row) => [`${row.userId} ${row.category}`, row]),
	);
	return (userId, category) => {
		const { inApp, email, push } =
			saved.get(`${userId} ${category}`) ?? DEFAULTS[category];
		return { inApp: inApp || LOCKED.has(category), email, push };
	};
}
