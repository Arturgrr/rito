import { useEffect, useState } from "react";

/** Espera a pessoa parar de digitar antes de buscar na API. */
export function useDebouncedValue<Value>(value: Value, delay = 300): Value {
	const [settled, setSettled] = useState(value);
	useEffect(() => {
		const timer = setTimeout(() => setSettled(value), delay);
		return () => clearTimeout(timer);
	}, [value, delay]);
	return settled;
}
