import { onlineManager } from "@tanstack/react-query";
import { WifiOffIcon } from "lucide-react";
import { useSyncExternalStore } from "react";

export function ConnectionNotice() {
	const online = useSyncExternalStore(
		(notify) => onlineManager.subscribe(notify),
		() => onlineManager.isOnline(),
		() => true,
	);
	return (
		<div role="status">
			{!online && (
				<p className="bg-warning-soft text-warning flex items-center justify-center gap-2 px-4 py-2.5 text-center font-medium">
					<WifiOffIcon aria-hidden className="size-5 shrink-0" />
					Sem internet. O que aparece na tela pode estar desatualizado.
				</p>
			)}
		</div>
	);
}
