export interface DiffPart {
	kind: "same" | "removed" | "added";
	text: string;
}
/** Uma linha do texto. Na alterada, `parts` mostra só as palavras que mudaram. */
export interface DiffLine {
	kind: "same" | "removed" | "added" | "changed";
	parts: DiffPart[];
}

/** Acima disso a comparação custaria segundos no celular; o trecho aparece como trocado inteiro. */
const MAX_CELLS = 4_000_000;

export function diffTexts(before: string, after: string): DiffLine[] {
	const lines: DiffLine[] = [];
	let removed: string[] = [];
	let added: string[] = [];
	const flush = () => {
		const pairs = Math.min(removed.length, added.length);
		for (let index = 0; index < pairs; index += 1) {
			lines.push(changedLine(removed[index] ?? "", added[index] ?? ""));
		}
		for (const [kind, rest] of [
			["removed", removed.slice(pairs)],
			["added", added.slice(pairs)],
		] as const) {
			for (const text of rest) lines.push({ kind, parts: [{ kind, text }] });
		}
		removed = [];
		added = [];
	};
	const visible = (text: string) =>
		text.split("\n").filter((line) => line.trim() !== "");
	for (const part of diffSequences(visible(before), visible(after))) {
		if (part.kind === "removed") removed.push(part.text);
		else if (part.kind === "added") added.push(part.text);
		else {
			flush();
			lines.push({ kind: "same", parts: [part] });
		}
	}
	flush();
	return lines;
}

function changedLine(before: string, after: string): DiffLine {
	const words = (text: string) => text.match(/\s+|[^\s]+/g) ?? [];
	const parts: DiffPart[] = [];
	for (const part of diffSequences(words(before), words(after))) {
		const last = parts.at(-1);
		if (last?.kind === part.kind) last.text += part.text;
		else parts.push({ ...part });
	}
	return { kind: "changed", parts };
}

/** Maior subsequência comum, depois de tirar o começo e o fim iguais. */
function diffSequences(
	before: readonly string[],
	after: readonly string[],
): DiffPart[] {
	let head = 0;
	while (head < before.length && before[head] === after[head]) head += 1;
	let tail = 0;
	while (
		tail < before.length - head &&
		tail < after.length - head &&
		before.at(-1 - tail) === after.at(-1 - tail)
	) {
		tail += 1;
	}
	const a = before.slice(head, before.length - tail);
	const b = after.slice(head, after.length - tail);
	const same = (texts: readonly string[]): DiffPart[] =>
		texts.map((text) => ({ kind: "same", text }));
	return [
		...same(before.slice(0, head)),
		...diffMiddle(a, b),
		...same(tail > 0 ? before.slice(-tail) : []),
	];
}

function diffMiddle(a: readonly string[], b: readonly string[]): DiffPart[] {
	const removed = (text: string): DiffPart => ({ kind: "removed", text });
	const added = (text: string): DiffPart => ({ kind: "added", text });
	if (a.length * b.length > MAX_CELLS) {
		return [...a.map(removed), ...b.map(added)];
	}
	const width = b.length + 1;
	const common = new Uint32Array((a.length + 1) * width);
	const at = (i: number, j: number) => common[i * width + j] ?? 0;
	for (let i = a.length - 1; i >= 0; i -= 1) {
		for (let j = b.length - 1; j >= 0; j -= 1) {
			common[i * width + j] =
				a[i] === b[j]
					? at(i + 1, j + 1) + 1
					: Math.max(at(i + 1, j), at(i, j + 1));
		}
	}
	const parts: DiffPart[] = [];
	let i = 0;
	let j = 0;
	while (i < a.length && j < b.length) {
		const left = a[i] ?? "";
		const right = b[j] ?? "";
		if (left === right) {
			parts.push({ kind: "same", text: left });
			i += 1;
			j += 1;
		} else if (at(i + 1, j) >= at(i, j + 1)) {
			parts.push(removed(left));
			i += 1;
		} else {
			parts.push(added(right));
			j += 1;
		}
	}
	return [...parts, ...a.slice(i).map(removed), ...b.slice(j).map(added)];
}
