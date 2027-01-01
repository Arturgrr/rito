import { Button, buttonVariants } from "@rito/ui/components/button";
import {
	Card,
	CardFooter,
	CardHeader,
	CardTitle,
} from "@rito/ui/components/card";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { onboardingQuery, useGuideProgress, useMarkStep } from "../-queries.ts";
import { GUIDE_STEPS } from "../-steps.tsx";
import { ProgressBar } from "./progress-bar.tsx";

/** Lembrete em Hoje, no fim da página, até terminar o guia ou a pessoa dispensar. Se algo falhar, some: ali o assunto é prazo. */
export function GuideCard() {
	const onboarding = useQuery(onboardingQuery);
	const visible =
		onboarding.data !== undefined &&
		!onboarding.data.completedSteps.includes("guide_hidden");
	const { count, next, loading, failed } = useGuideProgress({
		enabled: visible,
	});
	const hide = useMarkStep();
	if (!visible || loading || failed || !next) return null;
	return (
		<Card>
			<CardHeader>
				<CardTitle description={`Agora: ${GUIDE_STEPS[next].title}.`}>
					Primeiros passos
				</CardTitle>
			</CardHeader>
			<ProgressBar count={count} />
			<CardFooter>
				<Link to="/primeiros-passos" className={buttonVariants()}>
					Continuar
				</Link>
				<Button
					variant="ghost"
					pending={hide.isPending}
					onClick={() => hide.mutate("guide_hidden")}
				>
					Não mostrar mais aqui
				</Button>
			</CardFooter>
		</Card>
	);
}
