import { setupContactForm } from "./contact-form.ts";
import { setupScroll } from "./scroll.ts";

const form = document.querySelector<HTMLFormElement>("#contact-form");
if (form) setupContactForm(form);
setupScroll();
