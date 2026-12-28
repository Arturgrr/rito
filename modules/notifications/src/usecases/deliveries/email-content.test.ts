import { expect, test } from "vitest";
import { renderEmail } from "./email-content.ts";

test("e-mail escapa HTML do texto e do link, e o assunto fica numa linha só", () => {
	const { html, subject } = renderEmail({
		subject: "Assunto\r\nBcc: x@example.com <b>",
		sections: [
			{
				title: "<h1>título</h1>",
				lines: [
					{
						text: "<img src=x onerror=\"a()\"> & 'aspas'",
						path: '/x?a="><script>alert(1)</script>',
					},
				],
			},
		],
		publicUrl: "https://rito.example.com",
	});
	expect(subject).toBe("Assunto Bcc: x@example.com <b>");
	expect(html).not.toMatch(/<(img|script|h1|b)\b/);
	expect(html).toContain("&lt;img src=x onerror=&quot;a()&quot;&gt; &amp;");
	expect(html).toContain('href="https://rito.example.com/x?a=%22%3E%3Cscript');
});
