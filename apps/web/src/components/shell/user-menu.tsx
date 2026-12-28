import { Button } from "@rito/ui/components/button";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuGroup,
	DropdownMenuItem,
	DropdownMenuLabel,
	DropdownMenuLinkItem,
	DropdownMenuRadioGroup,
	DropdownMenuRadioItem,
	DropdownMenuSeparator,
	DropdownMenuTrigger,
} from "@rito/ui/components/dropdown-menu";
import { Link } from "@tanstack/react-router";
import {
	ChevronsUpDownIcon,
	CircleUserRoundIcon,
	LogOutIcon,
	MonitorIcon,
	MoonIcon,
	SunIcon,
	UserIcon,
} from "lucide-react";
import { useTheme } from "next-themes";
import { useMe, useSignOut } from "@/lib/session.ts";

const THEMES = [
	{ value: "light", label: "Claro", icon: SunIcon },
	{ value: "dark", label: "Escuro", icon: MoonIcon },
	{ value: "system", label: "Igual ao aparelho", icon: MonitorIcon },
];

export function UserMenu({ compact = false }: { compact?: boolean }) {
	const me = useMe();
	const signOut = useSignOut();
	const { theme, setTheme } = useTheme();
	return (
		<DropdownMenu>
			<DropdownMenuTrigger
				render={
					compact ? (
						<Button
							variant="ghost"
							size="icon"
							aria-label={`Sua conta: ${me.user.name}`}
						>
							<CircleUserRoundIcon aria-hidden className="size-6" />
						</Button>
					) : (
						<Button
							variant="ghost"
							className="h-auto w-full justify-start px-3 py-2 text-left"
						>
							<CircleUserRoundIcon aria-hidden className="size-6" />
							<span className="min-w-0 flex-1">
								<span className="block truncate">{me.user.name}</span>
								<span className="text-muted-foreground block truncate text-sm font-normal">
									{me.tenant?.name}
								</span>
							</span>
							<ChevronsUpDownIcon
								aria-hidden
								className="text-muted-foreground size-4"
							/>
						</Button>
					)
				}
			/>
			<DropdownMenuContent
				side={compact ? "bottom" : "top"}
				align={compact ? "end" : "start"}
			>
				<DropdownMenuGroup>
					<DropdownMenuLabel>{me.user.email}</DropdownMenuLabel>
					<DropdownMenuLinkItem render={<Link to="/configuracoes/conta" />}>
						<UserIcon aria-hidden />
						Minha conta
					</DropdownMenuLinkItem>
				</DropdownMenuGroup>
				<DropdownMenuSeparator />
				<DropdownMenuRadioGroup
					value={theme ?? "system"}
					onValueChange={setTheme}
				>
					<DropdownMenuLabel>Aparência</DropdownMenuLabel>
					{THEMES.map(({ value, label, icon: Icon }) => (
						<DropdownMenuRadioItem key={value} value={value}>
							<Icon aria-hidden />
							{label}
						</DropdownMenuRadioItem>
					))}
				</DropdownMenuRadioGroup>
				<DropdownMenuSeparator />
				<DropdownMenuItem onClick={() => signOut.mutate()}>
					<LogOutIcon aria-hidden />
					Sair
				</DropdownMenuItem>
			</DropdownMenuContent>
		</DropdownMenu>
	);
}
