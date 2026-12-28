import { Resend } from "resend";
import { z } from "zod";

export const mailerEnv = z
	.object({
		RESEND_API_KEY: z.string().startsWith("re_").optional(),
		/** Remetente de domínio verificado na Resend, por exemplo `Rito <avisos@exemplo.com.br>`. */
		MAIL_FROM: z.string().optional(),
	})
	.refine((env) => !env.RESEND_API_KEY || env.MAIL_FROM, {
		path: ["MAIL_FROM"],
		message: "obrigatório quando RESEND_API_KEY está definida",
	});

export interface Mail {
	to: string;
	subject: string;
	text: string;
	html?: string;
	/** Repetir a mesma chave em 24 h não envia de novo. */
	idempotencyKey?: string;
}

export interface Mailer {
	/** `false` quando não há provedor configurado: a tela precisa avisar que não sai e-mail. */
	readonly configured: boolean;
	send(mail: Mail): Promise<void>;
}

export function createMailer(
	env: z.output<typeof mailerEnv>,
	/** Chamado sem provedor (desenvolvimento). Não registre o corpo: pode ter link de acesso. */
	onSkipped: (mail: Mail) => void = () => {},
): Mailer {
	const { RESEND_API_KEY: key, MAIL_FROM: from } = env;
	if (!key || !from) {
		return {
			configured: false,
			async send(mail) {
				onSkipped(mail);
			},
		};
	}
	const resend = new Resend(key);
	return {
		configured: true,
		async send({ to, subject, text, html, idempotencyKey }) {
			const { error } = await resend.emails.send(
				{ from, to, subject, text, ...(html ? { html } : {}) },
				idempotencyKey ? { idempotencyKey } : {},
			);
			if (error) throw new Error(`Resend recusou o envio: ${error.name}`);
		},
	};
}
