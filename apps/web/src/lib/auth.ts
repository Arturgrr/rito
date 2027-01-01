import { ApiError } from "@rito/api-client";
import { createAuthClient } from "better-auth/client";
import { twoFactorClient } from "better-auth/client/plugins";

/** Rotas de `/api/auth`. Use sempre com `authCall`, que traduz os erros. */
export const authClient = createAuthClient({
	plugins: [twoFactorClient()],
	// Ele navegaria sozinho ao receber `url`; aqui quem decide é `followAgentRedirect`.
	disableDefaultFetchPlugins: true,
});

const EXPIRED_REQUEST =
	"Este pedido de conexão venceu. Volte ao aplicativo e comece a conexão de novo.";
const SIGN_IN_AGAIN = "Por segurança, saia e entre de novo para fazer isto.";

const MESSAGES: Record<string, string> = {
	INVALID_EMAIL_OR_PASSWORD: "E-mail ou senha incorretos.",
	INVALID_EMAIL: "Confira o e-mail digitado.",
	INVALID_PASSWORD: "Senha incorreta.",
	INVALID_CODE:
		"Código incorreto. Confira o código que está aparecendo agora no aplicativo.",
	INVALID_BACKUP_CODE:
		"Código reserva incorreto ou já usado. Cada um vale uma vez só.",
	INVALID_TWO_FACTOR_COOKIE:
		"O tempo para digitar o código acabou. Entre de novo com sua senha.",
	TOO_MANY_ATTEMPTS_REQUEST_NEW_CODE:
		"Muitas tentativas. Entre de novo com sua senha.",
	ACCOUNT_TEMPORARILY_LOCKED:
		"Muitos códigos errados. Por segurança, espere 15 minutos e tente de novo.",
	TOO_MANY_WRONG_PASSWORDS:
		"Muitas senhas erradas. Por segurança, espere 15 minutos e tente de novo.",
	PASSWORD_TOO_SHORT: "A senha precisa ter pelo menos 12 caracteres.",
	PASSWORD_TOO_LONG: "A senha pode ter até 200 caracteres.",
	INVALID_TOKEN: "Este link venceu ou já foi usado. Peça um novo.",
	SESSION_EXPIRED: SIGN_IN_AGAIN,
	SESSION_NOT_FRESH: SIGN_IN_AGAIN,
	invalid_signature: EXPIRED_REQUEST,
	invalid_request: EXPIRED_REQUEST,
};

/** Passos em que é preciso recomeçar pela senha. */
export const RESTART_SIGN_IN = new Set([
	"INVALID_TWO_FACTOR_COOKIE",
	"TOO_MANY_ATTEMPTS_REQUEST_NEW_CODE",
]);

interface AuthFailure {
	status: number;
	code?: string | undefined;
	error?: unknown;
}

/** Devolve os dados ou lança `ApiError` em português, como `unwrap` faz com a API. */
export async function authCall<
	Answer extends { data: unknown; error: AuthFailure | null },
>(request: Promise<Answer>): Promise<Extract<Answer, { error: null }>["data"]> {
	let result: Answer;
	try {
		result = await request;
	} catch (cause) {
		throw new ApiError({
			code: "offline",
			message: "Sem conexão com o Rito. Confira sua internet e tente de novo.",
			status: 0,
			cause,
		});
	}
	if (result.error) throw toApiError(result.error);
	return result.data;
}

function toApiError(failure: AuthFailure): ApiError {
	const { status } = failure;
	// As rotas de OAuth respondem `{ error }`; as outras, `{ code }`.
	const code =
		failure.code ??
		(typeof failure.error === "string" ? failure.error : undefined) ??
		"unknown";
	if (status === 429 && !MESSAGES[code]) {
		return new ApiError({
			code: "rate_limited",
			message: "Muitas tentativas. Espere um minuto e tente de novo.",
			status,
		});
	}
	const message =
		MESSAGES[code] ??
		(status === 401
			? "Entre na sua conta para continuar."
			: "Algo deu errado. Tente de novo em instantes.");
	return new ApiError({
		code: status === 401 && !MESSAGES[code] ? "unauthenticated" : code,
		message,
		status,
	});
}

/** Próximo passo quando o login acontece no meio da conexão de um agente. */
export function agentRedirectOf(data: unknown): string | null {
	return typeof data === "object" &&
		data !== null &&
		"redirect" in data &&
		data.redirect === true &&
		"url" in data &&
		typeof data.url === "string"
		? data.url
		: null;
}
