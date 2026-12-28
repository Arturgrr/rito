import { Tabs as TabsPrimitive } from "@base-ui/react/tabs";
import { cn } from "@rito/ui/lib/utils";

const tabListClass = "flex gap-1 overflow-x-auto border-b no-scrollbar";

const tabClass =
	"-mb-px flex h-11 shrink-0 items-center whitespace-nowrap border-transparent border-b-2 px-3 font-medium text-muted-foreground outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:ring-inset data-active:border-primary data-active:text-foreground";

const Tabs = TabsPrimitive.Root;

function TabsList({
	className,
	...props
}: Omit<TabsPrimitive.List.Props, "className"> & { className?: string }) {
	return (
		<TabsPrimitive.List className={cn(tabListClass, className)} {...props} />
	);
}

function TabsTab({
	className,
	...props
}: Omit<TabsPrimitive.Tab.Props, "className"> & { className?: string }) {
	return <TabsPrimitive.Tab className={cn(tabClass, className)} {...props} />;
}

function TabsPanel({
	className,
	...props
}: Omit<TabsPrimitive.Panel.Props, "className"> & { className?: string }) {
	return (
		<TabsPrimitive.Panel
			className={cn("pt-6 outline-none", className)}
			{...props}
		/>
	);
}

export { Tabs, TabsList, TabsPanel, TabsTab, tabClass, tabListClass };
