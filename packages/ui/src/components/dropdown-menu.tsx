import { Menu as MenuPrimitive } from "@base-ui/react/menu";
import { itemClass, popupClass } from "@rito/ui/components/select";
import { cn } from "@rito/ui/lib/utils";
import { CheckIcon } from "lucide-react";

const DropdownMenu = MenuPrimitive.Root;
const DropdownMenuTrigger = MenuPrimitive.Trigger;
const DropdownMenuGroup = MenuPrimitive.Group;
const DropdownMenuRadioGroup = MenuPrimitive.RadioGroup;

function DropdownMenuContent({
	className,
	align = "end",
	side = "bottom",
	...props
}: Omit<MenuPrimitive.Popup.Props, "className"> &
	Pick<MenuPrimitive.Positioner.Props, "align" | "side"> & {
		className?: string;
	}) {
	return (
		<MenuPrimitive.Portal>
			<MenuPrimitive.Positioner
				className="z-50 outline-none"
				align={align}
				side={side}
				sideOffset={6}
			>
				<MenuPrimitive.Popup
					className={cn(
						popupClass,
						"max-h-(--available-height) min-w-56",
						className,
					)}
					{...props}
				/>
			</MenuPrimitive.Positioner>
		</MenuPrimitive.Portal>
	);
}

function DropdownMenuLabel({
	className,
	...props
}: Omit<MenuPrimitive.GroupLabel.Props, "className"> & { className?: string }) {
	return (
		<MenuPrimitive.GroupLabel
			className={cn("text-muted-foreground px-3 py-2 text-sm", className)}
			{...props}
		/>
	);
}

function DropdownMenuItem({
	className,
	destructive = false,
	...props
}: Omit<MenuPrimitive.Item.Props, "className"> & {
	className?: string;
	destructive?: boolean;
}) {
	return (
		<MenuPrimitive.Item
			className={cn(
				itemClass,
				"[&_svg]:size-5",
				destructive && "text-destructive data-highlighted:text-destructive",
				className,
			)}
			{...props}
		/>
	);
}

/** Item que leva a outra página. Passe o link em `render`. */
function DropdownMenuLinkItem({
	className,
	...props
}: Omit<MenuPrimitive.LinkItem.Props, "className"> & { className?: string }) {
	return (
		<MenuPrimitive.LinkItem
			closeOnClick
			className={cn(itemClass, "[&_svg]:size-5", className)}
			{...props}
		/>
	);
}

function DropdownMenuRadioItem({
	className,
	children,
	...props
}: Omit<MenuPrimitive.RadioItem.Props, "className"> & { className?: string }) {
	return (
		<MenuPrimitive.RadioItem
			className={cn(itemClass, "[&_svg]:size-5", className)}
			{...props}
		>
			{children}
			<MenuPrimitive.RadioItemIndicator className="ml-auto">
				<CheckIcon aria-hidden />
			</MenuPrimitive.RadioItemIndicator>
		</MenuPrimitive.RadioItem>
	);
}

function DropdownMenuSeparator() {
	return <MenuPrimitive.Separator className="bg-border -mx-1 my-1 h-px" />;
}

export {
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
};
