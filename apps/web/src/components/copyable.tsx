import { CopyButton } from "@rito/ui/components/copy-button";

export function Copyable({ text }: { text: string }) {
	return (
		<div className="bg-muted flex flex-wrap items-center gap-3 rounded-lg p-3">
			<code className="min-w-0 flex-1 basis-56 wrap-anywhere">{text}</code>
			<CopyButton text={text} size="sm" />
		</div>
	);
}
