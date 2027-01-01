import { type RequestContext, systemContext } from "@rito/module-kit";

/** Consultas de antes do login não têm escritório; este valor só abre a transação. */
const NO_TENANT = "00000000-0000-0000-0000-000000000000";

export const anonymousContext = (): RequestContext =>
	systemContext(NO_TENANT, "identity");
