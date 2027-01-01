import type { paths } from "@rito/api-client";
import {
	queryOptions,
	useMutation,
	useQuery,
	useQueryClient,
} from "@tanstack/react-query";
import { api, unwrap } from "@/lib/api.ts";
import { pushStateQuery } from "@/lib/push.ts";
import { useMe } from "@/lib/session.ts";
import { casesQuery } from "../casos/-queries.ts";
import { agentsQuery, oabsQuery } from "../configuracoes/-queries.ts";
import { agreementsQuery } from "../financeiro/-queries.ts";
import { type Facts, guideProgress } from "./-progress.ts";

/** O que a pessoa marca à mão; o resto o Rito descobre sozinho. */
export type MarkedStep =
	paths["/identity/onboarding/steps/{step}"]["put"]["parameters"]["path"]["step"];

export const onboardingQuery = queryOptions({
	queryKey: ["identity", "onboarding"],
	queryFn: ({ signal }) => unwrap(api.GET("/identity/onboarding", { signal })),
});

export function useMarkStep() {
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: (step: MarkedStep) =>
			unwrap(
				api.PUT("/identity/onboarding/steps/{step}", {
					params: { path: { step } },
				}),
			),
		onSuccess: () =>
			queryClient.invalidateQueries({ queryKey: onboardingQuery.queryKey }),
	});
}

export function useGuideProgress({ enabled = true }: { enabled?: boolean }) {
	const { user } = useMe();
	const marked = useQuery({ ...onboardingQuery, enabled });
	const oabs = useQuery({ ...oabsQuery, enabled });
	const push = useQuery({ ...pushStateQuery(user.id), enabled });
	const cases = useQuery({ ...casesQuery({ page: 1 }), enabled });
	const agreements = useQuery({ ...agreementsQuery({ page: 1 }), enabled });
	const agents = useQuery({ ...agentsQuery, enabled });
	const queries = [marked, oabs, push, cases, agreements, agents];
	const facts: Facts = {
		marked: marked.data?.completedSteps,
		oabs: oabs.data?.length,
		pushOn: push.data && push.data === "on",
		cases: cases.data?.total,
		agreements: agreements.data?.total,
		agents: agents.data?.length,
	};
	return {
		...guideProgress(facts),
		loading: queries.some(({ isPending }) => isPending),
		failed: queries.some(({ isError }) => isError),
		retry: () =>
			queries.forEach((query) => {
				if (query.isError) void query.refetch();
			}),
	};
}
