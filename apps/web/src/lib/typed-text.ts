import { useSyncExternalStore } from "react";

/*
 * Sessão vencida com texto digitado na tela. Ir para o login jogaria o texto fora; então a tela fica como
 * está, avisa, e a pessoa entra de novo em outra aba. Quem confere a volta é `useSessionWatch`.
 */
const forms = new Set<() => boolean>();
const listeners = new Set<() => void>();
let watching = false;
let expired = false;

function setExpired(next: boolean): void {
	if (expired === next) return;
	expired = next;
	for (const notify of listeners) notify();
}

/** Registra um formulário. `form.Form` já faz isso. Devolve a função que desfaz. */
export function registerTypedText(hasChanges: () => boolean): () => void {
	forms.add(hasChanges);
	return () => {
		forms.delete(hasChanges);
	};
}

/** Só dentro do Rito: nas telas de entrada, sessão vencida é mesmo voltar ao começo. */
export function watchTypedText(): () => void {
	watching = true;
	return () => {
		watching = false;
		setExpired(false);
	};
}

/** `true` se há algo digitado, e então a tela não pode ser trocada pelo login. */
export function holdTypedText(): boolean {
	const hold = watching && [...forms].some((hasChanges) => hasChanges());
	setExpired(hold);
	return hold;
}

export function sessionRestored(): void {
	setExpired(false);
}

export function useSessionExpired(): boolean {
	return useSyncExternalStore(
		(notify) => {
			listeners.add(notify);
			return () => {
				listeners.delete(notify);
			};
		},
		() => expired,
		() => false,
	);
}
