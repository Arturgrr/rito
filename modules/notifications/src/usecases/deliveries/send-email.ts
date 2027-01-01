import { createHash } from "node:crypto";
import type { Logger } from "@rito/module-kit";
import type { EmailProvider } from "../../providers/email-provider.ts";
import type { EmailContent } from "./email-content.ts";
import { type Outcome, reasonOf } from "./outcome.ts";

export async function sendEmail(
	{ email, logger }: { email: EmailProvider; logger: Logger },
	to: string,
	batchId: string,
	content: EmailContent,
): Promise<Outcome> {
	if (!email.configured) {
		return { error: "E-mail não configurado no servidor.", retry: true };
	}
	// A chave muda com o conteúdo: a Resend recusa a mesma chave com texto diferente.
	const digest = createHash("sha256")
		.update(content.subject)
		.update(content.text)
		.digest("hex")
		.slice(0, 16);
	try {
		await email.send({
			to,
			...content,
			idempotencyKey: `rito-${batchId}-${digest}`,
		});
		return "sent";
	} catch (error) {
		logger.error({ err: error }, "email delivery failed");
		return { error: reasonOf(error), retry: true };
	}
}
