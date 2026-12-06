// Local previews of every email template with demo data. Sends nothing.
//
//   npx tsx server/email/preview.ts [outDir]
//
// Writes <name>.html + <name>.txt (the plain-text part sendEmail() would
// attach) and an index.html linking them all. Default outDir: email-previews/
// (gitignored). Set APP_URL=http://localhost:5199 with `npx vite --port 5199`
// running to see the logo and fonts before they are deployed.
import fs from "fs";
import path from "path";
import {
  verificationEmail, resendVerificationEmail, passwordResetEmail, adminLoginEmail,
  newsletterConfirmEmail, contactFormEmail, customEmail, licenseDeliveryEmail,
  reviewRequestEmail, newsletterCampaignEmail, weeklySmartLinkReportEmail,
} from "../email-templates";
import { htmlToText } from "./design-system";

const out = path.resolve(process.argv[2] || "email-previews");
fs.mkdirSync(out, { recursive: true });

const inHours = (h: number) => new Date(Date.now() + h * 3600_000);

const emails: Record<string, string> = {
  "01-verification": verificationEmail("482913", "demo.izvodjac", inHours(24)),
  "02-resend-verification": resendVerificationEmail("730154", inHours(19)),
  "03-password-reset": passwordResetEmail("205871"),
  "04-admin-login": adminLoginEmail("918364"),
  "05-newsletter-confirm": newsletterConfirmEmail("https://studioleflow.com/newsletter/potvrda?token=demo-token-123"),
  "06-contact-form": contactFormEmail({
    service: "Snimanje, mix i mastering",
    name: "Demo Klijent",
    email: "klijent@example.com",
    phone: "+381 60 000 0000",
    message: "Zdravo, imam gotov demo i želeo bih da ga snimimo profesionalno.\nTermin vikendom bi mi najviše odgovarao.",
    preferredDate: "2026-12-14",
    demoUrl: "https://example.com/demo-snimak",
  }),
  "07-custom": customEmail("Zdravo,\n\nTermin za snimanje je potvrđen za subotu u 14h. Ponesite tekstove i instrumental.\n\nVidimo se!"),
  "08-license": licenseDeliveryEmail({ contractNumber: "LF-2026-0042", contractType: "mix_master", createdAt: new Date(), verificationHash: "demo-hash" }),
  "09-review-request": reviewRequestEmail({ jobTitle: "Demo pesma", username: "demo.izvodjac" }),
  "10-newsletter-campaign": newsletterCampaignEmail(
    "<h2>Novo iz studija</h2><p>Ovog meseca smo završili tri nova projekta i otvorili termine za januar.</p><ul><li>Novi termini vikendom</li><li>Pogodi Pesmu svakog dana</li></ul><p><a href=\"https://studioleflow.com/projekti\">Pogledajte projekte</a></p>",
    "https://studioleflow.com/newsletter/odjava?token=demo",
    "Novo iz studija i termini za januar.",
  ),
  "11-weekly-report": weeklySmartLinkReportEmail({
    username: "demo.izvodjac",
    links: [
      { title: "Demo singl", slug: "demo-singl", thisWeek: 128, lastWeek: 96, topPlatform: "spotify" },
      { title: "Drugi singl", slug: "drugi", thisWeek: 41, lastWeek: 0, topPlatform: "youtube" },
      { title: "Stari singl", slug: "stari", thisWeek: 3, lastWeek: 9, topPlatform: null },
    ],
  }),
};

const links: string[] = [];
for (const [name, html] of Object.entries(emails)) {
  fs.writeFileSync(path.join(out, `${name}.html`), html);
  fs.writeFileSync(path.join(out, `${name}.txt`), htmlToText(html));
  links.push(`<li><a href="${name}.html">${name}</a> &middot; <a href="${name}.txt">tekst</a></li>`);
}
fs.writeFileSync(path.join(out, "index.html"), `<!DOCTYPE html><meta charset="utf-8"><title>Email previews</title><ul style="font-family:Arial;line-height:2">${links.join("")}</ul>`);
console.log(`${Object.keys(emails).length} previews -> ${out}`);
