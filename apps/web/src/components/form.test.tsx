// @vitest-environment jsdom
import { QueryClientProvider, useMutation } from "@tanstack/react-query";
import {
	createMemoryHistory,
	createRootRoute,
	createRoute,
	createRouter,
	Outlet,
	RouterProvider,
} from "@tanstack/react-router";
import {
	cleanup,
	fireEvent,
	render,
	screen,
	waitFor,
} from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { ApiError } from "@/lib/api.ts";
import { createQueryClient } from "@/lib/query-client.ts";
import { watchTypedText } from "@/lib/typed-text.ts";
import { DateFilter } from "./date-filter.tsx";
import { ErrorNotice } from "./error-notice.tsx";
import { useAppForm } from "./form.tsx";
import { QueryView } from "./query-view.tsx";
import { UnsavedGuard } from "./unsaved-guard.tsx";

afterEach(cleanup);

// O jsdom não tem rolagem.
Element.prototype.scrollIntoView = () => undefined;

async function open(
	component: () => React.ReactNode,
	path = "/casos/1",
	onLostAccess = () => undefined,
) {
	const root = createRootRoute({ component: Outlet });
	const route = createRoute({
		getParentRoute: () => root,
		path: "$",
		component,
	});
	const router = createRouter({
		routeTree: root.addChildren([route]),
		history: createMemoryHistory({ initialEntries: [path] }),
	});
	const queryClient = createQueryClient(onLostAccess);
	render(
		<QueryClientProvider client={queryClient}>
			<RouterProvider router={router as never} />
		</QueryClientProvider>,
	);
	await waitFor(() => expect(router.state.status).toBe("idle"));
	return { router, queryClient };
}

function NoteForm() {
	const form = useAppForm({ defaultValues: { note: "" } });
	return (
		<form.AppForm>
			<UnsavedGuard hasChanges={() => !form.state.isDefaultValue} />
			<form.Form>
				<form.AppField name="note">
					{(field) => <field.TextField label="Anotação" />}
				</form.AppField>
			</form.Form>
		</form.AppForm>
	);
}

const expiredSession = () =>
	Promise.reject(
		new ApiError({ code: "unauthenticated", message: "Entre", status: 401 }),
	);

test("sessão vencida com texto digitado mantém a tela e oferece entrar em outra aba", async () => {
	const onLostAccess = vi.fn();
	const stop = watchTypedText();
	const { queryClient } = await open(NoteForm, "/casos/1", onLostAccess);
	const lose = () =>
		queryClient
			.fetchQuery({ queryKey: [Math.random()], queryFn: expiredSession })
			.catch(() => undefined);

	fireEvent.change(await screen.findByLabelText("Anotação"), {
		target: { value: "ligar amanhã" },
	});
	await lose();
	expect(onLostAccess).not.toHaveBeenCalled();
	const link = await screen.findByText("Entre de novo em outra aba");
	expect(link.getAttribute("target")).toBe("_blank");
	expect(screen.getByLabelText<HTMLInputElement>("Anotação").value).toBe(
		"ligar amanhã",
	);

	fireEvent.change(screen.getByLabelText("Anotação"), {
		target: { value: "" },
	});
	await lose();
	expect(onLostAccess).toHaveBeenCalledOnce();
	stop();
});

test("salvar com a sessão vencida mostra um aviso só", async () => {
	const stop = watchTypedText();
	await open(function Save() {
		const save = useMutation({
			meta: { inlineError: true },
			mutationFn: expiredSession,
		});
		const form = useAppForm({
			defaultValues: { note: "" },
			onSubmit: () => save.mutateAsync(),
		});
		return (
			<form.AppForm>
				<form.Form>
					<ErrorNotice error={save.error} />
					<form.AppField name="note">
						{(field) => <field.TextField label="Anotação" />}
					</form.AppField>
					<form.SubmitButton>Salvar</form.SubmitButton>
				</form.Form>
			</form.AppForm>
		);
	});
	fireEvent.change(await screen.findByLabelText("Anotação"), {
		target: { value: "ligar amanhã" },
	});
	fireEvent.click(screen.getByText("Salvar"));
	await screen.findByText("Entre de novo em outra aba");
	await waitFor(() =>
		expect(screen.getByText("Salvar").hasAttribute("aria-busy")).toBe(false),
	);
	expect(screen.getAllByRole("alert")).toHaveLength(1);
	stop();
});

test("trocar de tela com algo digitado pergunta antes", async () => {
	const { router } = await open(NoteForm);
	fireEvent.change(await screen.findByLabelText("Anotação"), {
		target: { value: "x" },
	});
	void router.navigate({ href: "/hoje" });
	fireEvent.click(await screen.findByText("Continuar editando"));
	expect(router.state.location.pathname).toBe("/casos/1");
});

const query = (value: object) =>
	({
		data: undefined,
		isError: false,
		isPlaceholderData: false,
		...value,
	}) as never;

test("item que não existe mais aparece uma vez, com o caminho de volta", async () => {
	const message =
		"Caso: não encontramos este item. Ele pode ter sido removido.";
	await open(() => (
		<QueryView
			query={query({
				isError: true,
				error: new ApiError({ code: "not_found", message, status: 404 }),
			})}
		>
			{() => null}
		</QueryView>
	));
	expect(await screen.findAllByText(/não encontramos/)).toHaveLength(1);
	expect(
		screen
			.getByRole("link", { name: "Voltar para Casos" })
			.getAttribute("href"),
	).toBe("/casos");
	expect(screen.queryByText("Tentar de novo")).toBeNull();
});

test("página depois do fim volta para a última, sem dizer que não há nada", async () => {
	const onPageChange = vi.fn();
	await open(() => (
		<QueryView
			query={query({ data: { items: [], page: 9, pageSize: 20, total: 41 } })}
			onPageChange={onPageChange}
		>
			{() => <p>Nada aqui</p>}
		</QueryView>
	));
	await waitFor(() => expect(onPageChange).toHaveBeenCalledWith(3));
	expect(screen.queryByText("Nada aqui")).toBeNull();
});

test("o filtro de data só muda a lista com a data inteira", () => {
	const onChange = vi.fn();
	render(<DateFilter label="De" value={undefined} onChange={onChange} />);
	const input = screen.getByLabelText<HTMLInputElement>("De");
	for (const digit of "0903202") {
		fireEvent.change(input, { target: { value: input.value + digit } });
	}
	expect(input.value).toBe("09/03/202");
	expect(onChange).not.toHaveBeenCalled();
	fireEvent.change(input, { target: { value: `${input.value}6` } });
	expect(onChange).toHaveBeenCalledExactlyOnceWith("2026-03-09");
});
