import { courtsModule } from "@rito/courts";
import { documentsModule } from "@rito/documents";
import { envPort, parseEnv } from "@rito/env";
import { identityEnv } from "@rito/identity";
import { mailerEnv } from "@rito/mailer";
import { notificationsModule } from "@rito/notifications";
import { z } from "zod";

const serverEnv = z
	.object({
		NODE_ENV: z
			.enum(["development", "test", "production"])
			.default("production"),
		LOG_LEVEL: z.enum(["debug", "info", "warn", "error"]).default("info"),
		PORT: envPort.default(3000),
		/** Endereço que a pessoa digita no navegador. Vale para tela, API e MCP. */
		PUBLIC_URL: z
			.url({ protocol: /^https?$/ })
			.transform((value) => new URL(value).origin),
		/** Redes de proxies públicos à frente do Rito (por exemplo, as da Cloudflare), separadas por vírgula. */
		TRUSTED_PROXIES: z
			.string()
			.default("")
			.transform((value) => value.split(/[\s,;]+/).filter(Boolean))
			.pipe(
				z.array(
					z.union([z.cidrv4(), z.cidrv6(), z.ipv4(), z.ipv6()], {
						error: "use endereços como 173.245.48.0/20, separados por vírgula",
					}),
				),
			),
		/** Papel `rito_app`, sem privilégio de dono. */
		DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }),
	})
	.refine(
		(env) =>
			env.NODE_ENV !== "production" ||
			env.PUBLIC_URL.startsWith("https://") ||
			new URL(env.PUBLIC_URL).hostname === "localhost",
		{ path: ["PUBLIC_URL"], message: "em produção precisa ser https" },
	);

/** Cada módulo declara as próprias variáveis; aqui elas são validadas uma a uma. */
export function loadEnv(
	source: Record<string, string | undefined> = process.env,
) {
	const server = parseEnv(serverEnv, source);
	return {
		server,
		mailer: parseEnv(mailerEnv, source),
		identity: parseEnv(identityEnv, source),
		courts: parseEnv(courtsModule.env, source),
		documents: parseEnv(documentsModule.env, source),
		notifications: parseEnv(notificationsModule.env, source),
	};
}

export type Env = ReturnType<typeof loadEnv>;

export const migrateEnv = z.object({
	/** Dono do banco. Só a migração usa; não entregue ao servidor. */
	DATABASE_OWNER_URL: z.url({ protocol: /^postgres(ql)?$/ }),
	DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }),
});
