// LeFlow Editorial System - the email design system (2026-12-06).
//
// Swiss / editorial, monochrome: quality comes from type, proportion,
// alignment and white space, not decoration. No gradients, shadows, glows,
// pills, emoji or icons; radius 0 except 3px on buttons.
//
// Every email is built from these components; templates in
// server/email-templates.ts never hardcode a color, size or font.
//
// Email-client rules this file follows:
// - table layout, inline styles on every element (Gmail drops classes it
//   can't map); the <style> block only adds progressive extras: web fonts,
//   mobile padding, dark mode for Apple Mail / Outlook.com
// - Outlook desktop: fixed-width ghost table, VML button, and an mso-only
//   rule forcing Arial (Outlook falls back to Times for unknown web fonts)
// - the header is a dark band with the white logo, so the logo stays visible
//   in every mode: clients that invert colors (Gmail apps) never invert images
// - absolute https URLs for every asset, alt text on the logo
// - the OTP is real selectable text, never an image
// - a plain-text alternative is derived from the HTML in sendEmail()

const BASE_URL = (process.env.APP_URL || "https://studioleflow.com").replace(/\/$/, "");

// ─── EmailDesignTokens ──────────────────────────────────────────────────────
export const EmailDesignTokens = {
  color: {
    page: "#F2F2F2",          // outer background
    content: "#FFFFFF",       // content background
    surface: "#0C0C0C",       // header band, OTP panel, button
    ink: "#111111",           // primary text
    text: "#3A3A3A",          // body copy (16.9:1 is harsh at length; 11:1 on white)
    secondary: "#646464",     // supporting text, 5.9:1 on white, 5.3:1 on page
    muted: "#757575",         // metadata on white only (4.6:1)
    onDark: "#FFFFFF",
    onDarkSecondary: "#A3A3A3",
    line: "#DEDEDE",
    lineDark: "#383838",
  },
  font: {
    display: "'Clash Display', Arial, Helvetica, sans-serif",
    sans: "Satoshi, Arial, Helvetica, sans-serif",
    mono: "'Geist Mono', 'Courier New', Courier, monospace",
  },
  size: {
    display: 42, displayMobile: 32,
    heading: 22,
    body: 16,
    support: 14,
    meta: 12,
    otp: 46,
  },
  width: 560,
  pad: 40,
  padMobile: 24,
  space: { 1: 4, 2: 8, 3: 12, 4: 16, 5: 24, 6: 32, 7: 40, 8: 48, 9: 64 },
  radius: { button: 3 },
  // White logo on a baked-in #0C0C0C tile (10px inset): clients that invert
  // dark backgrounds in dark mode (Gmail iOS/Android) never touch images, so
  // the logo can't end up white-on-white. 118x100 asset shown at 59x50.
  logo: { src: `${BASE_URL}/email/leflow-logo-tile.png`, width: 59, height: 50, inset: 10 },
  baseUrl: BASE_URL,
  supportEmail: "podrska@studioleflow.com",
} as const;

const T = EmailDesignTokens;
const C = T.color;
const S = T.space;

export function esc(s: string): string {
  return String(s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

// ─── Time (Europe/Belgrade, Serbian genitive months) ───────────────────────
const MONTHS_GEN = ["januara", "februara", "marta", "aprila", "maja", "juna", "jula", "avgusta", "septembra", "oktobra", "novembra", "decembra"];

function belgradeParts(d: Date) {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/Belgrade",
    day: "numeric", month: "numeric", year: "numeric",
    hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).formatToParts(d);
  const get = (t: string) => parts.find(p => p.type === t)?.value ?? "";
  return { day: String(Number(get("day"))), month: Number(get("month")), year: get("year"), time: `${get("hour")}:${get("minute")}` };
}

/** "7. decembra 2026." */
export function formatDate(d: Date): string {
  const p = belgradeParts(d);
  return `${p.day}. ${MONTHS_GEN[p.month - 1]} ${p.year}.`;
}

/** "21:14" if today in Belgrade, otherwise "7. decembra u 21:14" */
export function formatDeadline(d: Date, now = new Date()): string {
  const p = belgradeParts(d);
  const n = belgradeParts(now);
  const sameDay = p.day === n.day && p.month === n.month && p.year === n.year;
  return sameDay ? p.time : `${p.day}. ${MONTHS_GEN[p.month - 1]} u ${p.time}`;
}

// ─── Primitives ─────────────────────────────────────────────────────────────
const sans = (size: number, color: string, extra = "") =>
  `margin:0;font-family:${T.font.sans};font-size:${size}px;color:${color};${extra}`;

// ─── EmailHeading ───────────────────────────────────────────────────────────
/** Display heading (Clash). level 2 = secondary heading in Satoshi. */
export function EmailHeading(text: string, opts: { level?: 1 | 2; spaceAfter?: number } = {}): string {
  const after = opts.spaceAfter ?? (opts.level === 2 ? S[3] : S[5]);
  if (opts.level === 2) {
    return `<h2 class="e-ink" style="margin:0 0 ${after}px;font-family:${T.font.sans};font-size:${T.size.heading}px;line-height:1.3;font-weight:600;letter-spacing:-0.2px;color:${C.ink};">${text}</h2>`;
  }
  return `<h1 class="e-ink e-h1" style="margin:0 0 ${after}px;font-family:${T.font.display};font-size:${T.size.display}px;line-height:1.08;font-weight:600;letter-spacing:-0.6px;word-spacing:0.12em;color:${C.ink};">${text}</h1>`;
}

// ─── EmailText ──────────────────────────────────────────────────────────────
type TextOpts = { tone?: "body" | "support" | "meta"; spaceAfter?: number; strong?: boolean };
export function EmailText(html: string, opts: TextOpts = {}): string {
  const tone = opts.tone ?? "body";
  const size = tone === "body" ? T.size.body : tone === "support" ? T.size.support : T.size.meta;
  const color = tone === "body" ? C.text : C.secondary;
  const cls = tone === "body" ? "e-text" : "e-muted";
  const after = opts.spaceAfter ?? (tone === "body" ? S[4] : S[3]);
  return `<p class="${cls}" style="${sans(size, color, `margin:0 0 ${after}px;line-height:${tone === "meta" ? 1.5 : 1.6};${opts.strong ? "font-weight:600;" : ""}`)}">${html}</p>`;
}

export function EmailLink(href: string, label: string): string {
  return `<a class="e-ink" href="${esc(href)}" style="color:${C.ink};text-decoration:underline;text-underline-offset:2px;">${label}</a>`;
}

// ─── EmailDivider ───────────────────────────────────────────────────────────
export function EmailDivider(opts: { top?: number; bottom?: number } = {}): string {
  return `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="margin:${opts.top ?? S[6]}px 0 ${opts.bottom ?? S[5]}px;"><tr><td class="e-line" style="border-top:1px solid ${C.line};font-size:0;line-height:0;height:1px;">&nbsp;</td></tr></table>`;
}

// ─── EmailButton (bulletproof, Outlook VML) ─────────────────────────────────
export function EmailButton(label: string, url: string, opts: { spaceAfter?: number } = {}): string {
  const href = esc(url);
  // VML needs a fixed width; ~8.6px per character at 15px semibold + padding
  const vmlWidth = Math.max(160, Math.round(label.length * 8.6 + 2 * S[5]));
  return `<table role="presentation" cellspacing="0" cellpadding="0" border="0" style="margin:${S[2]}px 0 ${opts.spaceAfter ?? S[6]}px;">
  <tr>
    <td>
      <!--[if mso]>
      <v:roundrect xmlns:v="urn:schemas-microsoft-com:vml" xmlns:w="urn:schemas-microsoft-com:office:word" href="${href}" style="height:48px;v-text-anchor:middle;width:${vmlWidth}px;" arcsize="6%" stroke="f" fillcolor="${C.surface}">
        <w:anchorlock/>
        <center style="color:${C.onDark};font-family:Arial,sans-serif;font-size:15px;font-weight:bold;">${label}</center>
      </v:roundrect>
      <![endif]-->
      <!--[if !mso]><!-- -->
      <a class="e-btn" href="${href}" style="display:inline-block;min-width:${vmlWidth - 2 * S[5]}px;padding:0 ${S[5]}px;background:${C.surface};border:1px solid ${C.surface};border-radius:${T.radius.button}px;color:${C.onDark};font-family:${T.font.sans};font-size:15px;font-weight:600;line-height:48px;text-align:center;text-decoration:none;-webkit-text-size-adjust:none;">${label}</a>
      <!--<![endif]-->
    </td>
  </tr>
</table>`;
}

/** The URL under a button for clients that block links in buttons. */
export function EmailButtonFallback(url: string): string {
  return EmailText(`Dugme ne radi? Otvorite ovaj link:<br><a class="e-ink" href="${esc(url)}" style="color:${C.ink};text-decoration:underline;word-break:break-all;">${esc(url)}</a>`, { tone: "meta" });
}

// ─── EmailOTP ───────────────────────────────────────────────────────────────
/** Flat black panel with the code as real, selectable text. */
export function EmailOTP(code: string, opts: { label: string; validity: string }): string {
  return `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="margin:${S[2]}px 0 ${S[5]}px;">
  <tr>
    <td class="e-otp" bgcolor="${C.surface}" style="background:${C.surface};padding:${S[6]}px ${S[6]}px ${S[5]}px;">
      <p style="${sans(T.size.meta, C.onDarkSecondary, "line-height:1.4;")}">${opts.label}</p>
      <p class="e-mono" data-otp="${esc(code)}" style="margin:${S[4]}px 0 ${S[5]}px;font-family:${T.font.mono};font-size:${T.size.otp}px;line-height:1;font-weight:500;letter-spacing:8px;color:${C.onDark};-webkit-user-select:all;user-select:all;">${esc(code)}</p>
      <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0"><tr><td style="border-top:1px solid ${C.lineDark};font-size:0;line-height:0;height:1px;">&nbsp;</td></tr></table>
      <p style="${sans(T.size.support - 1, C.onDarkSecondary, `margin-top:${S[4]}px;line-height:1.5;`)}">${opts.validity}</p>
    </td>
  </tr>
</table>`;
}

// ─── EmailSecurityNotice ────────────────────────────────────────────────────
/** Hairline, then a bold lead and a calm instruction. No icon, no box. */
export function EmailSecurityNotice(lead: string, body: string): string {
  return `${EmailDivider({ top: S[6], bottom: S[4] })}
<p class="e-muted" style="${sans(T.size.support, C.secondary, "line-height:1.6;")}"><strong class="e-ink" style="color:${C.ink};font-weight:600;">${lead}</strong> ${body}</p>`;
}

// ─── EmailMetadata ──────────────────────────────────────────────────────────
type MetaRow = { label: string; value: string; mono?: boolean };
/** Label/value rows between hairlines. Values are trusted HTML - escape data first. */
export function EmailMetadata(rows: MetaRow[], opts: { spaceAfter?: number } = {}): string {
  const tr = rows.map((r, i) => {
    const edge = `border-top:1px solid ${C.line};${i === rows.length - 1 ? `border-bottom:1px solid ${C.line};` : ""}`;
    return `
    <tr>
      <td class="e-line e-muted" data-label valign="top" style="${edge}padding:${S[3] + 1}px ${S[4]}px ${S[3] - 1}px 0;width:36%;font-family:${T.font.sans};font-size:${T.size.meta + 1}px;line-height:1.5;color:${C.secondary};">${r.label}</td>
      <td class="e-line e-ink${r.mono ? " e-mono" : ""}" valign="top" style="${edge}padding:${S[3]}px 0;font-family:${r.mono ? T.font.mono : T.font.sans};font-size:${T.size.support}px;line-height:1.5;font-weight:${r.mono ? 500 : 600};color:${C.ink};word-break:break-word;">${r.value}</td>
    </tr>`;
  }).join("");
  return `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="margin:${S[2]}px 0 ${opts.spaceAfter ?? S[6]}px;border-collapse:collapse;">${tr}</table>`;
}

/** A quoted block (a client's message): 2px ink rule on the left, not a card. */
export function EmailQuote(label: string, html: string): string {
  return `<p class="e-muted" style="${sans(T.size.meta, C.secondary, `margin-bottom:${S[2]}px;`)}">${label}</p>
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="margin:0 0 ${S[6]}px;">
  <tr><td class="e-rule e-text" style="border-left:2px solid ${C.ink};padding:${S[1]}px 0 ${S[1]}px ${S[4]}px;font-family:${T.font.sans};font-size:${T.size.body - 1}px;line-height:1.65;color:${C.text};">${html}</td></tr>
</table>`;
}

/** Big tabular figure for reports: number in Geist Mono + a label. */
export function EmailFigure(value: string, label: string): string {
  return `<table role="presentation" cellspacing="0" cellpadding="0" border="0" style="margin:${S[2]}px 0 ${S[6]}px;">
  <tr>
    <td valign="bottom" class="e-ink e-mono" style="font-family:${T.font.mono};font-size:${T.size.otp + 2}px;line-height:1;font-weight:500;letter-spacing:-1px;color:${C.ink};padding-right:${S[3]}px;">${value}</td>
    <td valign="bottom" class="e-muted" style="font-family:${T.font.sans};font-size:${T.size.support}px;line-height:1.4;color:${C.secondary};padding-bottom:4px;">${label}</td>
  </tr>
</table>`;
}

export function EmailSignoff(): string {
  return EmailText("Pozdrav,<br>Studio LeFlow", { spaceAfter: 0 });
}

// ─── EmailHeader ────────────────────────────────────────────────────────────
/** Dark band: original logo left, quiet category label right. The logo
 *  tile carries its own 10px inset, so the band's padding is reduced by it
 *  and the glyph still lines up with the content column. */
export function EmailHeader(category: string): string {
  return `<tr>
  <td class="e-band" bgcolor="${C.surface}" style="background:${C.surface};padding:${S[5] - T.logo.inset}px ${T.pad}px ${S[5] - T.logo.inset}px ${T.pad - T.logo.inset}px;">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0">
      <tr>
        <td valign="middle" style="line-height:0;">
          <a href="${T.baseUrl}" style="text-decoration:none;"><img src="${T.logo.src}" width="${T.logo.width}" height="${T.logo.height}" alt="Studio LeFlow" style="display:block;border:0;outline:none;width:${T.logo.width}px;height:${T.logo.height}px;color:${C.onDark};font-family:${T.font.sans};font-size:11px;font-weight:600;line-height:14px;"></a>
        </td>
        <td valign="middle" align="right" style="font-family:${T.font.sans};font-size:${T.size.meta}px;line-height:1.4;color:${C.onDarkSecondary};">${category}</td>
      </tr>
    </table>
  </td>
</tr>`;
}

// ─── EmailFooter ────────────────────────────────────────────────────────────
export function EmailFooter(opts: { note?: string; unsubscribeUrl?: string } = {}): string {
  const link = (href: string, label: string) =>
    `<a href="${esc(href)}" style="color:${C.secondary};text-decoration:underline;">${label}</a>`;
  const year = new Date().getFullYear();
  return `<tr>
  <td class="e-pad" style="padding:${S[6]}px ${T.pad}px 0;">
    ${opts.note ? `<p style="${sans(T.size.meta, C.secondary, `line-height:1.6;margin-bottom:${S[3]}px;`)}">${opts.note}</p>` : ""}
    <p style="${sans(T.size.meta, C.secondary, "line-height:1.8;")}">
      Studio LeFlow, Beograd &nbsp;&middot;&nbsp; ${link(T.baseUrl, "studioleflow.com")} &nbsp;&middot;&nbsp; ${link(`mailto:${T.supportEmail}`, T.supportEmail)}${opts.unsubscribeUrl ? ` &nbsp;&middot;&nbsp; ${link(opts.unsubscribeUrl, "Odjavi se")}` : ""}
    </p>
    <p style="${sans(T.size.meta, C.secondary, `line-height:1.6;margin-top:${S[1]}px;`)}">&copy; ${year} Studio LeFlow</p>
  </td>
</tr>`;
}

// ─── BaseEmailLayout ────────────────────────────────────────────────────────
export type LayoutOptions = {
  category: string;          // right side of the header band
  preheader: string;         // inbox preview line
  title?: string;            // <title>, defaults to "Studio LeFlow"
  footerNote?: string;       // why the reader got this email
  unsubscribeUrl?: string;   // newsletters only
};

export function BaseEmailLayout(body: string, opts: LayoutOptions): string {
  const fonts = `${T.baseUrl}/fonts`;
  return `<!DOCTYPE html>
<html lang="sr" xmlns="http://www.w3.org/1999/xhtml" xmlns:v="urn:schemas-microsoft-com:vml" xmlns:o="urn:schemas-microsoft-com:office:office">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="X-UA-Compatible" content="IE=edge">
<meta name="x-apple-disable-message-reformatting">
<meta name="format-detection" content="telephone=no,date=no,address=no,email=no">
<meta name="color-scheme" content="light dark">
<meta name="supported-color-schemes" content="light dark">
<title>${esc(opts.title ?? "Studio LeFlow")}</title>
<!--[if mso]>
<noscript><xml><o:OfficeDocumentSettings><o:PixelsPerInch>96</o:PixelsPerInch></o:OfficeDocumentSettings></xml></noscript>
<style>* { font-family: Arial, Helvetica, sans-serif !important; } .e-mono { font-family: 'Courier New', Courier, monospace !important; }</style>
<![endif]-->
<style>
  /* Web fonts where the client allows them (Apple Mail, iOS); Arial otherwise */
  @font-face { font-family: 'Satoshi'; src: url('${fonts}/satoshi-variable.woff2') format('woff2'); font-weight: 300 900; font-style: normal; }
  @font-face { font-family: 'Clash Display'; src: url('${fonts}/clash-display-variable.woff2') format('woff2'); font-weight: 200 700; font-style: normal; }
  @font-face { font-family: 'Geist Mono'; src: url('${fonts}/geist-mono-latin.woff2') format('woff2'); font-weight: 100 900; font-style: normal; }
  body, table, td, a { -webkit-text-size-adjust: 100%; -ms-text-size-adjust: 100%; }
  table, td { mso-table-lspace: 0pt; mso-table-rspace: 0pt; }
  img { -ms-interpolation-mode: bicubic; }
  a[x-apple-data-detectors] { color: inherit !important; text-decoration: none !important; }
  u + #body a { color: inherit; text-decoration: none; }

  /* Staff-written newsletter HTML (rich text editor) */
  .e-content h1, .e-content h2 { font-family: ${T.font.display}; color: ${C.ink}; font-weight: 600; letter-spacing: -0.4px; word-spacing: 0.1em; line-height: 1.15; margin: 0 0 ${S[4]}px; }
  .e-content h1 { font-size: 30px; } .e-content h2 { font-size: 24px; }
  .e-content h3 { font-family: ${T.font.sans}; font-size: 18px; font-weight: 600; color: ${C.ink}; margin: 0 0 ${S[3]}px; }
  .e-content p { margin: 0 0 ${S[4]}px; }
  .e-content a { color: ${C.ink}; text-decoration: underline; }
  .e-content img { max-width: 100%; height: auto; display: block; }
  .e-content ul, .e-content ol { margin: 0 0 ${S[4]}px; padding-left: 22px; }
  .e-content > :first-child { margin-top: 0; }

  @media screen and (max-width: 600px) {
    .e-pad { padding-left: ${T.padMobile}px !important; padding-right: ${T.padMobile}px !important; }
    .e-band { padding-left: ${T.padMobile - T.logo.inset}px !important; padding-right: ${T.padMobile}px !important; }
    .e-body { padding-top: ${S[6]}px !important; padding-bottom: ${S[6]}px !important; }
    .e-outer { padding: 0 !important; }
    .e-h1 { font-size: ${T.size.displayMobile}px !important; line-height: 1.1 !important; }
    .e-otp { padding: ${S[5]}px !important; }
    .e-otp p[data-otp] { font-size: 40px !important; letter-spacing: 6px !important; }
  }

  /* Dark mode: Apple Mail, iOS, Outlook.com ([data-ogsc]/[data-ogsb]) */
  @media (prefers-color-scheme: dark) {
    .e-page { background: #000000 !important; }
    .e-body { background: #141414 !important; }
    .e-ink, .e-content h1, .e-content h2, .e-content h3, .e-content a { color: ${C.onDark} !important; }
    .e-text { color: #D4D4D4 !important; }
    .e-muted { color: ${C.onDarkSecondary} !important; }
    .e-line { border-color: ${C.lineDark} !important; }
    .e-rule { border-color: ${C.onDark} !important; }
    .e-otp { border: 1px solid ${C.lineDark} !important; }
    .e-btn { background: ${C.onDark} !important; border-color: ${C.onDark} !important; color: ${C.surface} !important; }
  }
  [data-ogsb] .e-page { background: #000000 !important; }
  [data-ogsb] .e-body { background: #141414 !important; }
  [data-ogsc] .e-ink { color: ${C.onDark} !important; }
  [data-ogsc] .e-text { color: #D4D4D4 !important; }
  [data-ogsc] .e-muted { color: ${C.onDarkSecondary} !important; }
  [data-ogsb] .e-btn { background: ${C.onDark} !important; }
  [data-ogsc] .e-btn { color: ${C.surface} !important; }
</style>
</head>
<body id="body" class="e-page" style="margin:0;padding:0;width:100%;background:${C.page};-webkit-font-smoothing:antialiased;">
<div class="e-preheader" style="display:none;max-height:0;max-width:0;overflow:hidden;opacity:0;font-size:1px;line-height:1px;color:${C.page};mso-hide:all;">${esc(opts.preheader)}${"&#8199;&#65279;&#847;".repeat(30)}</div>
<table role="presentation" class="e-page" width="100%" cellspacing="0" cellpadding="0" border="0" bgcolor="${C.page}" style="background:${C.page};">
  <tr>
    <td class="e-outer" align="center" style="padding:${S[7]}px ${S[4]}px ${S[8]}px;">
      <!--[if mso]><table role="presentation" width="${T.width}" cellspacing="0" cellpadding="0" border="0" align="center"><tr><td><![endif]-->
      <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="width:100%;max-width:${T.width}px;">
        ${EmailHeader(opts.category)}
        <tr>
          <td class="e-pad e-body" bgcolor="${C.content}" style="background:${C.content};padding:${S[8]}px ${T.pad}px ${T.pad}px;font-family:${T.font.sans};font-size:${T.size.body}px;line-height:1.6;color:${C.text};">
            ${body}
          </td>
        </tr>
        ${EmailFooter({ note: opts.footerNote, unsubscribeUrl: opts.unsubscribeUrl })}
      </table>
      <!--[if mso]></td></tr></table><![endif]-->
    </td>
  </tr>
</table>
</body>
</html>`;
}

// ─── Plain-text alternative ─────────────────────────────────────────────────
/** Derives a readable text/plain part from an email built with this system. */
export function htmlToText(html: string): string {
  let s = html;
  s = s.replace(/<head[\s\S]*?<\/head>/i, "");
  s = s.replace(/<div class="e-preheader"[\s\S]*?<\/div>/i, "");
  s = s.replace(/<!--\[if mso\]>[\s\S]*?<!\[endif\]-->/gi, "");
  s = s.replace(/<!--[\s\S]*?-->/g, "");
  // source whitespace means nothing; the structure below decides line breaks
  s = s.replace(/\s+/g, " ");
  // metadata labels read "Label: value"
  s = s.replace(/(<td[^>]*data-label[^>]*>[\s\S]*?)<\/td>/gi, "$1:</td>");
  s = s.replace(/<a\b[^>]*href="([^"]*)"[^>]*>([\s\S]*?)<\/a>/gi, (_m, href: string, label: string) => {
    const text = label.replace(/<[^>]+>/g, "").trim();
    const url = href.replace(/&amp;/g, "&");
    if (!text) return ""; // image-only link (the header logo)
    const bare = url.replace(/^mailto:/, "").replace(/^https?:\/\//, "").replace(/\/$/, "");
    return text === url || text === bare || text.replace(/&amp;/g, "&") === url ? text : `${text} (${url})`;
  });
  s = s.replace(/<br\s*\/?>/gi, "\n");
  s = s.replace(/<\/(p|h1|h2|h3)>/gi, "\n\n");
  s = s.replace(/<\/(tr|li|div)>/gi, "\n");
  s = s.replace(/<(h1|h2)\b[^>]*>/gi, "\n");
  s = s.replace(/<li\b[^>]*>/gi, "- ");
  s = s.replace(/<\/td>/gi, " ");
  s = s.replace(/<[^>]+>/g, "");
  s = s
    .replace(/&nbsp;/g, " ").replace(/&middot;/g, "·").replace(/&copy;/g, "©")
    .replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">")
    .replace(/&#(\d+);/g, (_m, n) => String.fromCharCode(Number(n)))
    .replace(/&amp;/g, "&");
  s = s.replace(/[ ﻿͏]/g, "");
  return s
    .split("\n").map(l => l.replace(/[ \t]+/g, " ").trim())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}
