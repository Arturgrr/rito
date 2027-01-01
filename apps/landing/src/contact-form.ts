export interface Contact {
	name: string;
	area: string;
	message: string;
}

/** Endereço do WhatsApp com a mensagem pronta. Quem envia é a pessoa, pelo aparelho dela. */
export function contactUrl(
	whatsappUrl: string,
	{ name, area, message }: Contact,
): string {
	const subject = area ? ` Assunto: ${area}.` : "";
	const text = `Olá, meu nome é ${name.trim()}.${subject}\n\n${message.trim()}`;
	return `${whatsappUrl}?text=${encodeURIComponent(text)}`;
}

/** O navegador confere os campos obrigatórios antes de disparar o `submit`. */
export function setupContactForm(form: HTMLFormElement): void {
	const value = (id: string) => {
		const field = form.querySelector<HTMLInputElement>(`#${id}`);
		return field?.value ?? "";
	};
	form.addEventListener("submit", (event) => {
		event.preventDefault();
		const url = contactUrl(form.action, {
			name: value("contact-name"),
			area: value("contact-area"),
			message: value("contact-message"),
		});
		window.open(url, "_blank", "noopener");
	});
}
