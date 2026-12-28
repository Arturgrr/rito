import { toast } from "@rito/ui/components/toast";
import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "@tanstack/react-router";
import { useEffect } from "react";
import { meQuery } from "./session.ts";
import {
	sessionRestored,
	useSessionExpired,
	watchTypedText,
} from "./typed-text.ts";

/** Uma vez, na moldura do Rito. Ao voltar da outra aba, confere se a pessoa já entrou de novo. */
export function useSessionWatch(): void {
	const queryClient = useQueryClient();
	const router = useRouter();
	const expired = useSessionExpired();
	useEffect(() => watchTypedText(), []);
	useEffect(() => {
		if (!expired) return;
		let current = true;
		async function check() {
			if (document.visibilityState === "hidden") return;
			try {
				await queryClient.fetchQuery({ ...meQuery, staleTime: 0 });
			} catch {
				// Ainda sem login (ou sem rede). O aviso no formulário continua.
				return;
			}
			if (!current) return;
			sessionRestored();
			toast.success("Você entrou de novo. Já pode salvar.");
			void queryClient.invalidateQueries();
			void router.invalidate();
		}
		window.addEventListener("focus", check);
		document.addEventListener("visibilitychange", check);
		return () => {
			current = false;
			window.removeEventListener("focus", check);
			document.removeEventListener("visibilitychange", check);
		};
	}, [expired, queryClient, router]);
}
