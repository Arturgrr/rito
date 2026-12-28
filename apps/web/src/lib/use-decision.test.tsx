// @vitest-environment jsdom
import {
	QueryClient,
	QueryClientProvider,
	useQuery,
} from "@tanstack/react-query";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { ApiError } from "./api.ts";
import { useDecision } from "./use-decision.ts";

const toast = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn() }));
vi.mock("@rito/ui/components/toast", () => ({ toast }));

afterEach(() => {
	cleanup();
	vi.clearAllMocks();
});

/** A lista já carregou uma vez, e refazê-la nunca termina: o servidor caiu. */
async function openWithServerDown() {
	const queryKey = ["prazos"];
	const queryFn = vi
		.fn<() => Promise<string[]>>()
		.mockResolvedValueOnce([])
		.mockReturnValue(new Promise(() => undefined));
	const queryClient = new QueryClient();
	const { result } = renderHook(
		() => {
			const list = useQuery({ queryKey, queryFn });
			return { list, decide: useDecision(queryKey) };
		},
		{
			wrapper: ({ children }) => (
				<QueryClientProvider client={queryClient}>
					{children}
				</QueryClientProvider>
			),
		},
	);
	await waitFor(() => expect(result.current.list.isSuccess).toBe(true));
	return { decide: result.current.decide, queryFn };
}

const failWith = (code: string, status: number) => () =>
	Promise.reject(new ApiError({ code, message: "Não deu.", status }));

test("a falha aparece na hora, sem esperar a lista ser refeita", async () => {
	const { decide, queryFn } = await openWithServerDown();
	await act(() =>
		expect(decide(failWith("offline", 0), "Feito.")).rejects.toThrow(
			"Não deu.",
		),
	);
	expect(toast.error).toHaveBeenCalledExactlyOnceWith("Não deu.");
	expect(queryFn).toHaveBeenCalledTimes(2);
});

test("no conflito também, embora a janela só feche com a lista refeita", async () => {
	const { decide } = await openWithServerDown();
	const closed = vi.fn();
	await act(async () => {
		void decide(failWith("conflict", 409), "Feito.").then(closed);
	});
	await waitFor(() => expect(toast.error).toHaveBeenCalledOnce());
	expect(closed).not.toHaveBeenCalled();
});

test("sessão vencida não abre um segundo aviso", async () => {
	const { decide } = await openWithServerDown();
	await act(() =>
		expect(
			decide(failWith("unauthenticated", 401), "Feito."),
		).rejects.toThrow(),
	);
	expect(toast.error).not.toHaveBeenCalled();
	expect(toast.success).not.toHaveBeenCalled();
});
