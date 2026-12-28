import { useMemberName } from "./members.ts";
import { useMe } from "./session.ts";

/** Quem fez, para históricos: `Você`, `Agente de IA`, `Rito` ou o nome de outra pessoa do escritório. */
export function useActorName() {
	const { user } = useMe();
	const memberName = useMemberName();
	return (kind: "user" | "agent" | "system", userId: string | null): string => {
		if (kind === "agent") return "Agente de IA";
		if (kind === "system") return "Rito";
		return userId === user.id ? "Você" : memberName(userId);
	};
}
