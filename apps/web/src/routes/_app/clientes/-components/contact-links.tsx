export function PhoneLink({ phone }: { phone: string }) {
	return (
		<a
			href={`tel:${phone.replace(/[^\d+]/g, "")}`}
			className="text-primary underline underline-offset-4 hover:no-underline"
		>
			{phone}
		</a>
	);
}

export function EmailLink({ email }: { email: string }) {
	return (
		<a
			href={`mailto:${email}`}
			className="text-primary underline underline-offset-4 hover:no-underline"
		>
			{email}
		</a>
	);
}
