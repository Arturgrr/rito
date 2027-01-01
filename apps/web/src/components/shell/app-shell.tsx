import { Sheet, SheetContent, SheetTrigger } from "@rito/ui/components/sheet";
import { cn } from "@rito/ui/lib/utils";
import { Link, useRouterState } from "@tanstack/react-router";
import { MenuIcon } from "lucide-react";
import { type ReactNode, useState } from "react";
import { Logo } from "@/components/logo.tsx";
import { useKeepFocus } from "@/lib/use-keep-focus.ts";
import { useSessionWatch } from "@/lib/use-session-watch.ts";
import { NavLink } from "./nav-link.tsx";
import { DAILY, GUIDE, OFFICE, SETTINGS } from "./navigation.ts";
import { NotificationBell } from "./notification-bell.tsx";
import { UserMenu } from "./user-menu.tsx";

export function AppShell({ children }: { children: ReactNode }) {
	useKeepFocus("#conteudo");
	useSessionWatch();
	return (
		<div className="lg:grid lg:min-h-dvh lg:grid-cols-[17rem_1fr]">
			<a
				href="#conteudo"
				className="bg-primary text-primary-foreground sr-only z-50 rounded-lg px-4 py-3 focus:not-sr-only focus:fixed focus:top-3 focus:left-3"
			>
				Pular para o conteúdo
			</a>
			<Sidebar />
			<div className="flex min-w-0 flex-col">
				<header className="bg-card flex h-14 items-center justify-between border-b pr-2 pl-4 lg:hidden">
					<Link to="/hoje" aria-label="Rito, ir para Hoje">
						<Logo className="[&_svg]:size-8" />
					</Link>
					<div className="flex items-center">
						<NotificationBell />
						<UserMenu compact />
					</div>
				</header>
				<main
					id="conteudo"
					tabIndex={-1}
					className="mx-auto w-full max-w-6xl flex-1 px-4 pt-6 pb-28 outline-none sm:px-6 lg:px-10 lg:py-10"
				>
					{children}
				</main>
			</div>
			<BottomBar />
		</div>
	);
}

function Sidebar() {
	return (
		<div className="bg-card sticky top-0 hidden h-dvh flex-col border-r lg:flex">
			<div className="m-4 mb-2 flex items-center justify-between">
				<Link
					to="/hoje"
					aria-label="Rito, ir para Hoje"
					className="rounded-lg p-1"
				>
					<Logo />
				</Link>
				<NotificationBell />
			</div>
			<nav
				aria-label="Principal"
				className="flex flex-1 flex-col gap-1 overflow-y-auto p-3"
			>
				{DAILY.map((item) => (
					<NavLink key={item.to} item={item} />
				))}
				<hr className="my-2" />
				{OFFICE.map((item) => (
					<NavLink key={item.to} item={item} />
				))}
				<NavLink item={GUIDE} className="mt-auto" />
				<NavLink item={SETTINGS} />
			</nav>
			<div className="border-t p-3">
				<UserMenu />
			</div>
		</div>
	);
}

const barItemClass =
	"flex min-h-14 flex-1 flex-col items-center justify-center gap-0.5 rounded-lg text-muted-foreground text-xs outline-none focus-visible:ring-3 focus-visible:ring-ring aria-[current=page]:font-semibold aria-[current=page]:text-primary data-[current=true]:font-semibold data-[current=true]:text-primary";

function BottomBar() {
	const [open, setOpen] = useState(false);
	const others = [...OFFICE, GUIDE, SETTINGS];
	const inOthers = useRouterState({
		select: ({ location }) =>
			others.some(({ to }) => location.pathname.startsWith(to)),
	});
	return (
		<nav
			aria-label="Principal"
			className="bg-card fixed inset-x-0 bottom-0 z-40 flex border-t px-1 pb-[env(safe-area-inset-bottom)] lg:hidden"
		>
			{DAILY.map(({ to, label, icon: Icon }) => (
				<Link key={to} to={to} className={barItemClass}>
					<Icon aria-hidden className="size-6" />
					{label}
				</Link>
			))}
			<Sheet open={open} onOpenChange={setOpen}>
				<SheetTrigger
					data-current={inOthers}
					className={cn(barItemClass, "cursor-pointer")}
				>
					<MenuIcon aria-hidden className="size-6" />
					Mais
				</SheetTrigger>
				<SheetContent side="bottom" title="Mais telas">
					<div className="flex flex-col gap-1">
						{others.map((item) => (
							<NavLink
								key={item.to}
								item={item}
								className="min-h-12"
								onClick={() => setOpen(false)}
							/>
						))}
					</div>
				</SheetContent>
			</Sheet>
		</nav>
	);
}
