import type { UnitOfWork } from "@rito/db";

export const auditRemoval = (audit: UnitOfWork["audit"]) =>
	audit({
		action: "push_subscription.deleted",
		entityType: "push_subscription",
		entityId: null,
		summary: "Avisos por push desativados em um aparelho.",
	});
