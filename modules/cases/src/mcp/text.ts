export const cut = (text: string | null, max: number) =>
	text && text.length > max ? `${text.slice(0, max)}… [cortado]` : text;
