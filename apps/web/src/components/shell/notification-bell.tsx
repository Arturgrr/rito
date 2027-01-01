import { Button } from "@rito/ui/components/button";
import { Sheet, SheetContent, SheetTrigger } from "@rito/ui/components/sheet";
import { EmptyState } from "@rito/ui/components/states";
import { cn } from "@rito/ui/lib/utils";
import {
	useInfiniteQuery,
	useQuery,
	useQueryClient,
} from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { BellIcon, CheckIcon } from "lucide-react";
import { useEffect, useState } from "react";
import { QueryView } from "@/components/query-view.tsx";
import {
	inboxQuery,
	notificationsKey,
	unreadCountQuery,
	useMarkAllRead,
	useMarkRead,
} from "@/lib/notifications.ts";
import { describeInstant } from "@/lib/relative-date.ts";
import { safeReturnPath } from "@/lib/return-path.ts";

export function NotificationBell({ className }: { className?: string }) {
	const [open, setOpen] = useState(false);
	const { data, isError } = useQuery(unreadCountQuery);
	useRefreshAfterActions();
	const unread = data?.unread ?? 0;
	// Sem resposta, "0" enganaria: pode haver aviso de prazo que a tela não conseguiu buscar.
	const label = isError
		? "Avisos: não foi possível conferir se há novos"
		: unread === 0
			? "Avisos"
			: unread === 1
				? "1 aviso"
				: `${unread} avisos`;
	return (
		<Sheet open={open} onOpenChange={setOpen}>
			<SheetTrigger
				render={
					<Button
						variant="ghost"
						size="icon"
						aria-label={label}
						title={label}
						className={cn("relative", className)}
					>
						<BellIcon aria-hidden className="size-6" />
						{(isError || unread > 0) && (
							<span
								aria-hidden
								className={cn(
									"absolute top-0.5 right-0 grid h-5 min-w-5 place-items-center rounded-full px-1 text-xs font-semibold tabular-nums",
									isError
										? "bg-warning-soft text-warning border-warning border"
										: "bg-destructive text-destructive-foreground",
								)}
							>
								{isError ? "!" : unread > 99 ? "99+" : unread}
							</span>
						)}
					</Button>
				}
			/>
			<SheetContent title="Avisos">
				<Inbox onLeave={() => setOpen(false)} />
			</SheetContent>
		</Sheet>
	);
}

/** O servidor baixa o aviso resolvido um instante depois da ação que o resolveu. */
const SETTLE_MS = 4_000;

/** Tratar uma publicação, confirmar um prazo ou aprovar um documento encerra o aviso sobre ele. */
function useRefreshAfterActions() {
	const queryClient = useQueryClient();
	useEffect(() => {
		let timer: ReturnType<typeof setTimeout> | undefined;
		const stop = queryClient.getMutationCache().subscribe((event) => {
			if (event.type !== "updated" || event.action.type !== "success") return;
			clearTimeout(timer);
			timer = setTimeout(
				() =>
					// O cabeçalho do celular e a barra lateral têm um sino cada: basta uma busca.
					void queryClient.invalidateQueries(
						{ queryKey: notificationsKey },
						{ cancelRefetch: false },
					),
				SETTLE_MS,
			);
		});
		return () => {
			stop();
			clearTimeout(timer);
		};
	}, [queryClient]);
}

function Inbox({ onLeave }: { onLeave: () => void }) {
	const navigate = useNavigate();
	const inbox = useInfiniteQuery(inboxQuery);
	const markRead = useMarkRead();
	const markAllRead = useMarkAllRead();
	return (
		<QueryView query={inbox}>
			{({ pages }) => {
				// Aviso novo empurra os outros: o mesmo pode vir em duas páginas.
				const items = [
					...new Map(
						pages.flatMap((page) => page.items).map((item) => [item.id, item]),
					).values(),
				];
				const [newest] = items;
				if (!newest) return <EmptyState icon={BellIcon} title="Nenhum aviso" />;
				return (
					<>
						{items.some(({ readAt }) => !readAt) && (
							<Button
								variant="outline"
								size="sm"
								className="mb-2"
								pending={markAllRead.isPending}
								onClick={() => markAllRead.mutate(newest.id)}
							>
								<CheckIcon aria-hidden />
								Marcar todos como lidos
							</Button>
						)}
						<ul className="divide-y">
							{items.map((item) => (
								<li key={item.id} className="flex items-start gap-1 py-1.5">
									<button
										type="button"
										className="hover:bg-accent focus-visible:ring-ring/50 -ml-3 flex min-w-0 flex-1 cursor-pointer gap-3 rounded-lg px-3 py-2 text-left outline-none focus-visible:ring-3"
										onClick={() => {
											if (!item.readAt) markRead.mutate(item.id);
											onLeave();
											void navigate({ href: safeReturnPath(item.path) });
										}}
									>
										<span
											aria-hidden
											className={cn(
												"mt-2 size-2.5 shrink-0 rounded-full",
												!item.readAt && "bg-primary",
											)}
										/>
										<span className="min-w-0">
											<span
												className={cn(
													"block wrap-anywhere",
													!item.readAt && "font-semibold",
												)}
											>
												{!item.readAt && (
													<span className="sr-only">Não lido: </span>
												)}
												{item.title}
											</span>
											{item.body && (
												<span className="block wrap-anywhere whitespace-pre-line">
													{item.body}
												</span>
											)}
											<span className="text-muted-foreground block text-sm">
												{describeInstant(item.createdAt)}
											</span>
										</span>
									</button>
									{!item.readAt && (
										<Button
											variant="ghost"
											size="icon"
											aria-label={`Marcar como lido: ${item.title}`}
											title="Marcar como lido"
											onClick={() => markRead.mutate(item.id)}
										>
											<CheckIcon aria-hidden />
										</Button>
									)}
								</li>
							))}
						</ul>
						{inbox.hasNextPage && (
							<Button
								variant="outline"
								className="mt-3 w-full"
								pending={inbox.isFetchingNextPage}
								onClick={() => void inbox.fetchNextPage()}
							>
								Mostrar mais antigos
							</Button>
						)}
					</>
				);
			}}
		</QueryView>
	);
}
