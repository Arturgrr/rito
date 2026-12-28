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

function describe(error: { name: string; statusCode: number | null }): string {
	return error.statusCode === null || error.statusCode >= 500
		? "O serviço de e-mail está fora do ar ou não respondeu."
		: "O serviço de e-mail recusou o envio.";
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
			if (error) {
				// O código do provedor vai para o log, não para a tela.
				throw new Error(describe(error), { cause: new Error(error.name) });
			}
		},
	};
}
