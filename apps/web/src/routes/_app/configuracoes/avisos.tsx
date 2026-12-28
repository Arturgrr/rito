import { createFileRoute } from "@tanstack/react-router";
import { FailedDeliveries } from "./-components/failed-deliveries.tsx";
import { NotificationPreferences } from "./-components/notification-preferences.tsx";
import { PushDevice } from "./-components/push-device.tsx";

export const Route = createFileRoute("/_app/configuracoes/avisos")({
	head: () => ({ meta: [{ title: "Avisos · Rito" }] }),
	component: () => (
		<>
			<PushDevice />
			<NotificationPreferences />
			<FailedDeliveries />
		</>
	),
});
