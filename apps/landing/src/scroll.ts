/**
 * Movimento conforme a página rola. No HTML:
 * - `data-parallax="90"`: quantos pixels o elemento desliza enquanto atravessa a tela (negativo sobe);
 * - `data-turn="8"`: quantos graus ele gira no mesmo trecho.
 */
export function setupScroll(): void {
	const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;
	revealOnEnter();

	const nav = document.querySelector<HTMLElement>(".nav");
	const hero = document.querySelector<HTMLElement>(".hero");
	const stage = document.querySelector<HTMLElement>(".stage");
	const track = document.querySelector<HTMLElement>(".stage-track");
	const darkSections = [...document.querySelectorAll(".stage, .contact-panel")];
	const moving = reducedMotion
		? []
		: [...document.querySelectorAll<HTMLElement>("[data-parallax]")];
	const wide = matchMedia("(min-width: 821px)");
	if (reducedMotion) stage?.classList.add("static");

	/** Quantos pixels os passos do "Como funciona" andam para o lado. Zero quando viram lista. */
	let travel = 0;
	const measure = () => {
		if (!stage || !track) return;
		if (reducedMotion || !wide.matches) {
			stage.style.height = "";
			travel = 0;
			return;
		}
		const padding = Number.parseFloat(getComputedStyle(track).paddingLeft) || 0;
		travel = Math.max(0, track.scrollWidth + padding - innerWidth);
		stage.style.height = `${travel + innerHeight * 1.15}px`;
	};

	const update = () => {
		document.documentElement.style.setProperty(
			"--scroll",
			String(Math.round(scrollY)),
		);
		if (nav && hero) {
			const middle = nav.offsetHeight / 2;
			nav.classList.toggle("scrolled", scrollY > 20);
			nav.classList.toggle(
				"on-dark",
				darkSections.some((section) => {
					const { top, bottom } = section.getBoundingClientRect();
					return top <= middle && bottom >= middle;
				}),
			);
		}
		if (!reducedMotion) {
			hero?.style.setProperty(
				"--hero-progress",
				Math.min(1, scrollY / innerHeight).toFixed(4),
			);
		}
		if (stage && travel) {
			const { top, height } = stage.getBoundingClientRect();
			const progress = clamp(-top / (height - innerHeight), 0, 1);
			stage.style.setProperty("--stage-progress", progress.toFixed(4));
			stage.style.setProperty("--shift", (progress * travel).toFixed(1));
		}
		for (const element of moving) {
			const box = element.parentElement?.getBoundingClientRect();
			if (!box || box.bottom < -innerHeight || box.top > innerHeight * 2) {
				continue;
			}
			const center = box.top + box.height / 2;
			const position = clamp(
				(innerHeight / 2 - center) / innerHeight,
				-1.5,
				1.5,
			);
			const { parallax, turn } = element.dataset;
			element.style.transform = `translate3d(0, ${(position * Number(parallax)).toFixed(1)}px, 0) rotate(${(position * Number(turn ?? 0)).toFixed(2)}deg)`;
		}
	};

	let scheduled = false;
	const schedule = () => {
		if (scheduled) return;
		scheduled = true;
		requestAnimationFrame(() => {
			scheduled = false;
			update();
		});
	};
	const remeasure = () => {
		measure();
		schedule();
	};
	addEventListener("scroll", schedule, { passive: true });
	addEventListener("resize", remeasure);
	addEventListener("load", remeasure);
	measure();
	update();
}

function revealOnEnter(): void {
	const observer = new IntersectionObserver(
		(entries) => {
			for (const { isIntersecting, target } of entries) {
				if (!isIntersecting) continue;
				target.classList.add("seen");
				observer.unobserve(target);
			}
		},
		{ rootMargin: "0px 0px -8% 0px" },
	);
	for (const element of document.querySelectorAll<HTMLElement>(".reveal")) {
		const siblings = [...(element.parentElement?.children ?? [])].filter(
			(sibling) => sibling.classList.contains("reveal"),
		);
		element.style.setProperty("--order", String(siblings.indexOf(element)));
		observer.observe(element);
	}
}

function clamp(value: number, min: number, max: number): number {
	return Math.min(max, Math.max(min, value));
}
