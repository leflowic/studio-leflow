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
import { demoEmails } from "./demo-data";
import { htmlToText } from "./design-system";

const out = path.resolve(process.argv[2] || "email-previews");
fs.mkdirSync(out, { recursive: true });

const emails = demoEmails();

const links: string[] = [];
for (const [name, html] of Object.entries(emails)) {
  fs.writeFileSync(path.join(out, `${name}.html`), html);
  fs.writeFileSync(path.join(out, `${name}.txt`), htmlToText(html));
  links.push(`<li><a href="${name}.html">${name}</a> &middot; <a href="${name}.txt">tekst</a></li>`);
}
fs.writeFileSync(path.join(out, "index.html"), `<!DOCTYPE html><meta charset="utf-8"><title>Email previews</title><ul style="font-family:Arial;line-height:2">${links.join("")}</ul>`);
console.log(`${Object.keys(emails).length} previews -> ${out}`);
