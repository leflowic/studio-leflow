// Sends every email template, with demo data, to one address - for checking
// the design in real mail clients. Needs the production Resend credentials:
//
//   PowerShell:
//   $env:RESEND_API_KEY="re_..."; $env:RESEND_FROM_EMAIL="noreply@mail.studioleflow.com"
//   npx tsx server/email/send-test.ts adresa@example.com [01-verification,04-admin-login]
//
// Run it in your own terminal so the key never lands in a chat log.
import { demoEmails } from "./demo-data";
import { sendEmail } from "../resend-client";

const SUBJECTS: Record<string, string> = {
  "01-verification": "Verifikacioni kod za Studio LeFlow",
  "02-resend-verification": "Novi verifikacioni kod - Studio LeFlow",
  "03-password-reset": "Kod za promenu lozinke - Studio LeFlow",
  "04-admin-login": "Kod za prijavu na admin panel",
  "05-newsletter-confirm": "Potvrdite prijavu na newsletter - Studio LeFlow",
  "06-contact-form": "Novi upit: Snimanje, mix i mastering - Demo Klijent",
  "07-custom": "Poruka iz studija",
  "08-license": "Licenca LF-2026-0042 - Studio LeFlow",
  "09-review-request": "\"Demo pesma\" je isporučena - Studio LeFlow",
  "10-newsletter-campaign": "Novo iz studija",
  "11-weekly-report": "Tvoja muzika prošle nedelje",
};

const to = process.argv[2];
if (!to || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) {
  console.error("Upotreba: npx tsx server/email/send-test.ts adresa@example.com [imena,odvojena,zarezom]");
  process.exit(1);
}
const only = process.argv[3]?.split(",");
const emails = Object.entries(demoEmails()).filter(([n]) => !only || only.includes(n));

for (const [name, html] of emails) {
  await sendEmail({ to, subject: `[Test] ${SUBJECTS[name] ?? name}`, html });
  console.log(`poslato: ${name}`);
  await new Promise(r => setTimeout(r, 600)); // stay under Resend's rate limit
}
console.log(`Gotovo: ${emails.length} emailova na ${to}`);
