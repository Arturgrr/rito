/**
 * Só o que a tela e a conexão de agentes usam. O Better Auth oferece muito mais (apagar escritório, mudar
 * papel, desligar 2FA, cadastrar cliente OAuth) sem passar pelas regras do Rito, então o resto fica fechado,
 * inclusive o que uma atualização dele acrescentar.
 */
const ALLOWED = new Set([
	"/sign-in/email",
	"/sign-out",
	"/get-session",
	"/list-sessions",
	"/revoke-session",
	"/revoke-other-sessions",
	"/change-password",
	"/request-password-reset",
	"/reset-password",
	"/two-factor/enable",
	"/two-factor/verify-totp",
	"/two-factor/verify-backup-code",
	"/two-factor/generate-backup-codes",
	"/oauth2/authorize",
	"/oauth2/consent",
	"/oauth2/continue",
	"/oauth2/public-client",
	"/oauth2/token",
	"/oauth2/revoke",
	"/oauth2/userinfo",
	"/jwks",
	"/error",
]);
const PREFIX = "/api/auth";

export function isAuthPathAllowed(url: string): boolean {
	const { pathname } = new URL(url, "http://rito.invalid");
	const path = pathname.slice(PREFIX.length);
	return (
		ALLOWED.has(path) ||
		// Link do e-mail de nova senha.
		/^\/reset-password\/[\w-]+$/.test(path) ||
		path.startsWith("/.well-known/")
	);
}
