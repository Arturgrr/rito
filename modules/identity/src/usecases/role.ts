import type { Role } from "@rito/module-kit";

/** Papel desconhecido vale o menor. */
export function toRole(value: string): Role {
	return value === "owner" || value === "admin" ? value : "member";
}
