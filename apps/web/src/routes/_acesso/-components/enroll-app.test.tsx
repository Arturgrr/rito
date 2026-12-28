// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, test } from "vitest";
import { EnrollApp } from "./enroll-app.tsx";

afterEach(cleanup);

test("quem está no mesmo aparelho abre o aplicativo de códigos sem a câmera", () => {
	const totpUri = "otpauth://totp/Rito:ana%40exemplo.com?secret=ABCDEFGH";
	render(
		<QueryClientProvider client={new QueryClient()}>
			<EnrollApp
				enrollment={{ totpUri, backupCodes: [] }}
				onConfirmed={() => undefined}
			/>
		</QueryClientProvider>,
	);
	expect(
		screen.getByText("Abrir no aplicativo de códigos").getAttribute("href"),
	).toBe(totpUri);
	expect(screen.getByText("ABCD EFGH")).toBeTruthy();
});
