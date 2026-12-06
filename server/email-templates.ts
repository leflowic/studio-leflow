import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import {
  EmailDesignTokens as T,
  BaseEmailLayout,
  EmailHeading,
  EmailText,
  EmailLink,
  EmailButton,
  EmailButtonFallback,
  EmailOTP,
  EmailSecurityNotice,
  EmailMetadata,
  EmailQuote,
  EmailFigure,
  EmailSignoff,
  esc,
  formatDate,
  formatDeadline,
} from './email/design-system';

// Transactional + newsletter email templates, all built on the LeFlow
// Editorial System (server/email/design-system.ts, 2026-12-06). Templates
// only compose components and write copy - no colors, sizes or fonts here.
// Each type gets its own composition: OTP emails are heading + code panel +
// security notice with no button; action emails get one button; reports lead
// with a figure; the internal contact email is a metadata sheet + quote.

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const BASE_URL = T.baseUrl;
const SUPPORT = T.supportEmail;

function loadLogo(): string | null {
  try {
    return fs.readFileSync(path.resolve(__dirname, '..', 'public', 'leflow-logo.png')).toString('base64');
  } catch {
    return null;
  }
}

const logoBase64 = loadLogo();

export const logoAttachment = logoBase64 ? {
  filename: 'leflow-logo.png',
  content: logoBase64,
  contentType: 'image/png',
  contentId: 'leflow-logo',
} : null;

// Code lifetimes - these mirror the server, they don't set it:
// password reset + admin login codes expire 15 min after they're stored
// (storage.setPasswordResetToken / setAdminLoginToken); a registration code
// is valid until the pending registration expires (24h, auth.ts).
const SHORT_CODE_MS = 15 * 60 * 1000;

function shortCodeValidity(): string {
  return `Važi 15 minuta, do ${formatDeadline(new Date(Date.now() + SHORT_CODE_MS))} po beogradskom vremenu.`;
}

// ─── 1. Registration verification ───────────────────────────────────────────
export function verificationEmail(code: string, username: string, expiresAt?: Date): string {
  const until = expiresAt ?? new Date(Date.now() + 24 * 60 * 60 * 1000);
  return BaseEmailLayout(`
    ${EmailHeading(`Dobrodošli, ${esc(username)}`)}
    ${EmailText('Još jedan korak do aktivnog naloga. Unesite ovaj kod na stranici za verifikaciju.')}
    ${EmailOTP(code, { label: 'Verifikacioni kod', validity: `Važi 24 sata, do ${formatDeadline(until)} po beogradskom vremenu.` })}
    ${EmailSecurityNotice('Niste pravili nalog?', 'Ignorišite ovaj email. Bez koda nalog neće biti aktiviran.')}
  `, {
    category: 'Registracija',
    title: 'Verifikacioni kod',
    preheader: `Vaš verifikacioni kod je ${code}. Važi 24 sata.`,
    footerNote: 'Ovaj email ste dobili jer je ova adresa upisana pri registraciji na studioleflow.com.',
  });
}

// ─── 2. Resend verification code ────────────────────────────────────────────
// A new code replaces the old one but keeps the registration's original
// deadline, so the validity shown is that deadline, not a fresh countdown.
export function resendVerificationEmail(code: string, expiresAt?: Date): string {
  const validity = expiresAt
    ? `Važi do ${formatDeadline(expiresAt)} po beogradskom vremenu, kada ističe zahtev za registraciju.`
    : 'Važi dok traje zahtev za registraciju, najduže 24 sata od prijave.';
  return BaseEmailLayout(`
    ${EmailHeading('Novi verifikacioni kod')}
    ${EmailText('Zatražili ste novi kod. Prethodni više ne važi.')}
    ${EmailOTP(code, { label: 'Verifikacioni kod', validity })}
    ${EmailSecurityNotice('Niste tražili novi kod?', 'Ignorišite ovaj email. Bez koda nalog neće biti aktiviran.')}
  `, {
    category: 'Registracija',
    title: 'Novi verifikacioni kod',
    preheader: `Novi verifikacioni kod: ${code}.`,
  });
}

// ─── 3. Password reset ──────────────────────────────────────────────────────
export function passwordResetEmail(code: string): string {
  return BaseEmailLayout(`
    ${EmailHeading('Promena lozinke')}
    ${EmailText('Zatražena je promena lozinke za Vaš nalog. Ako ste to bili Vi, unesite ovaj kod.')}
    ${EmailOTP(code, { label: 'Kod za promenu lozinke', validity: shortCodeValidity() })}
    ${EmailSecurityNotice('Niste tražili promenu?', 'Lozinka ostaje ista i ništa ne morate da radite. Kod nikome ne prosleđujte.')}
  `, {
    category: 'Sigurnost naloga',
    title: 'Kod za promenu lozinke',
    preheader: `Kod za promenu lozinke: ${code}. Važi 15 minuta.`,
  });
}

// ─── 4. Admin 2FA login ─────────────────────────────────────────────────────
export function adminLoginEmail(code: string): string {
  return BaseEmailLayout(`
    ${EmailHeading('Prijava na admin panel')}
    ${EmailText('Lozinka je ispravna. Za završetak prijave unesite ovaj kod.')}
    ${EmailOTP(code, { label: 'Kod za prijavu', validity: shortCodeValidity() })}
    ${EmailSecurityNotice('Niste se Vi prijavljivali?', `Neko zna Vašu lozinku. Promenite je odmah i javite se na ${EmailLink(`mailto:${SUPPORT}`, SUPPORT)}.`)}
  `, {
    category: 'Admin panel',
    title: 'Kod za prijavu',
    preheader: `Kod za prijavu na admin panel: ${code}. Važi 15 minuta.`,
  });
}

// ─── 5. Newsletter double opt-in ────────────────────────────────────────────
export function newsletterConfirmEmail(confirmUrl: string): string {
  return BaseEmailLayout(`
    ${EmailHeading('Potvrdite prijavu na newsletter')}
    ${EmailText('Nova izdanja iz studija i povremene akcije. Ne šaljemo često.')}
    ${EmailButton('Potvrdi prijavu', confirmUrl, { spaceAfter: 16 })}
    ${EmailButtonFallback(confirmUrl)}
    ${EmailSecurityNotice('Niste se prijavljivali?', 'Ignorišite ovaj email. Bez potvrde Vas nećemo dodati na listu.')}
  `, {
    category: 'Newsletter',
    title: 'Potvrda prijave',
    preheader: 'Još jedan klik do prijave na newsletter Studio LeFlow.',
  });
}

// ─── 6. Contact form notification (internal, to podrska@) ──────────────────
export function contactFormEmail(data: {
  service: string;
  name: string;
  email: string;
  phone: string;
  message: string;
  preferredDate?: string;
  demoUrl?: string;
}): string {
  const rows = [
    { label: 'Usluga', value: esc(data.service) },
    { label: 'Ime', value: esc(data.name) },
    { label: 'Email', value: EmailLink(`mailto:${data.email}`, esc(data.email)) },
    { label: 'Telefon', value: data.phone ? EmailLink(`tel:${data.phone.replace(/[^\d+]/g, '')}`, esc(data.phone)) : '-', mono: !!data.phone },
  ];
  if (data.preferredDate) rows.push({ label: 'Željeni termin', value: esc(data.preferredDate), mono: true });
  if (data.demoUrl) rows.push({ label: 'Demo snimak', value: `<span style="word-break:break-all;">${EmailLink(data.demoUrl, esc(data.demoUrl))}</span>`, mono: false });

  return BaseEmailLayout(`
    ${EmailHeading(esc(data.service))}
    ${EmailText(`${esc(data.name)} je poslao/la upit preko kontakt forme.`)}
    ${EmailMetadata(rows)}
    ${EmailQuote('Poruka', esc(data.message).replace(/\n/g, '<br>'))}
    ${EmailButton('Odgovori', `mailto:${data.email}?subject=${encodeURIComponent('Re: upit - Studio LeFlow')}`, { spaceAfter: 12 })}
    ${EmailText('Obećali smo odgovor u roku od 24h.', { tone: 'meta', spaceAfter: 0 })}
  `, {
    category: 'Novi upit',
    title: 'Novi upit',
    preheader: `${data.name}: ${data.message.replace(/\s+/g, ' ').slice(0, 90)}`,
  });
}

// ─── 7. Custom admin email (EmailTab) ───────────────────────────────────────
// A personal letter: no heading, just the text and a signoff.
export function customEmail(body: string): string {
  return BaseEmailLayout(`
    <div class="e-text" style="font-family:${T.font.sans};font-size:${T.size.body}px;line-height:1.65;color:${T.color.text};margin:0 0 ${T.space[5]}px;">${esc(body).replace(/\n/g, '<br>')}</div>
    ${EmailSignoff()}
  `, {
    category: 'Poruka',
    preheader: body.replace(/\s+/g, ' ').slice(0, 110),
  });
}

// ─── 8. License delivery ────────────────────────────────────────────────────
export function licenseDeliveryEmail(data: {
  contractNumber: string;
  contractType: string;
  createdAt: Date;
  verificationHash?: string | null;
}): string {
  const typeLabel = data.contractType === 'mix_master'
    ? 'Mix i master'
    : data.contractType === 'copyright_transfer'
      ? 'Prenos autorskih prava'
      : 'Prodaja instrumentala';
  const verifyUrl = data.verificationHash ? `${BASE_URL}/proveri/${data.verificationHash}` : null;

  return BaseEmailLayout(`
    ${EmailHeading('Vaša licenca je u prilogu')}
    ${EmailText('Sačuvajte PDF iz priloga. To je zvanični dokument o pravima na delo.')}
    ${EmailMetadata([
      { label: 'Broj licence', value: esc(data.contractNumber), mono: true },
      { label: 'Vrsta', value: typeLabel },
      { label: 'Datum izdavanja', value: formatDate(new Date(data.createdAt)) },
    ])}
    ${verifyUrl ? `${EmailText('Svako može da proveri da je licenca prava.', { tone: 'support', spaceAfter: 8 })}${EmailButton('Proveri licencu', verifyUrl, { spaceAfter: 0 })}` : ''}
    ${EmailSecurityNotice('Pitanja u vezi sa licencom?', `Pišite na ${EmailLink(`mailto:${SUPPORT}`, SUPPORT)}.`)}
  `, {
    category: 'Licenca',
    title: `Licenca ${data.contractNumber}`,
    preheader: `Licenca ${data.contractNumber} (${typeLabel}) je u prilogu.`,
  });
}

// ─── 9. Delivery + review request ───────────────────────────────────────────
// Same link as the "Recenzije na Google-u" button on home.tsx - a Google
// search page, not a direct "write a review" composer (no Place ID on file
// yet). Swap both places if a search.google.com/local/writereview?placeid=
// link is obtained.
const GOOGLE_REVIEW_URL = 'https://www.google.com/search?q=Studio+LeFlow+Beograd';

export function reviewRequestEmail(data: { jobTitle: string; username: string }): string {
  return BaseEmailLayout(`
    ${EmailText(`Ćao ${esc(data.username)},`, { tone: 'support', spaceAfter: 8 })}
    ${EmailHeading(`„${esc(data.jobTitle)}“ je isporučena`)}
    ${EmailText('Pesma je završena i isporučena. Hvala što ste radili sa nama.')}
    ${EmailText('Ako ste zadovoljni, recenzija na Google-u nam mnogo znači. Tako nas pronalaze drugi izvođači.')}
    ${EmailButton('Ostavi recenziju', GOOGLE_REVIEW_URL, { spaceAfter: 24 })}
    ${EmailText(`Kratak utisak možete ostaviti i na svom ${EmailLink(`${BASE_URL}/dashboard`, 'nalogu')}, pored statusa pesme.`, { tone: 'support', spaceAfter: 24 })}
    ${EmailSignoff()}
  `, {
    category: 'Isporuka',
    title: 'Pesma je isporučena',
    preheader: `"${data.jobTitle}" je isporučena.`,
  });
}

// ─── 10. Newsletter campaign ────────────────────────────────────────────────
// Wraps the staff-written rich-text HTML (NewsletterTab / RichTextEditor) in
// the brand layout and adds the per-subscriber unsubscribe link. The content
// keeps its own headings; .e-content styles them in the system's type.
export function newsletterCampaignEmail(contentHtml: string, unsubscribeUrl: string, preheader: string): string {
  return BaseEmailLayout(`
    <div class="e-text e-content" style="font-family:${T.font.sans};font-size:${T.size.body}px;line-height:1.65;color:${T.color.text};margin:0 0 ${T.space[5]}px;">${contentHtml}</div>
    ${EmailSignoff()}
  `, {
    category: 'Newsletter',
    preheader,
    unsubscribeUrl,
    footerNote: 'Ovaj email ste dobili jer ste se prijavili na newsletter Studio LeFlow.',
  });
}

// ─── 11. Weekly smart link report (owners) ───────────────────────────────────
// Sent Monday mornings by server/engagement-jobs.ts to users who own a smart
// link with at least one visitor last week. Numbers are unique visitors (one
// per network), the same metric the owner sees on the dashboard.
const PLATFORM_NAME: Record<string, string> = {
  spotify: 'Spotify', youtube: 'YouTube', apple_music: 'Apple Music', soundcloud: 'SoundCloud', tidal: 'Tidal', deezer: 'Deezer',
};

function posetilaca(n: number): string {
  const m10 = n % 10, m100 = n % 100;
  if (m10 === 1 && m100 !== 11) return 'posetilac';
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return 'posetioca';
  return 'posetilaca';
}

export function weeklySmartLinkReportEmail(data: {
  username: string;
  links: Array<{ title: string; slug: string; thisWeek: number; lastWeek: number; topPlatform: string | null }>;
}): string {
  const C = T.color;
  const sorted = [...data.links].sort((a, b) => b.thisWeek - a.thisWeek);
  const total = sorted.reduce((a, l) => a + l.thisWeek, 0);
  const rows = sorted.map((l, i) => {
    const diff = l.thisWeek - l.lastWeek;
    const trend = l.lastWeek === 0 ? (l.thisWeek > 0 ? 'prva nedelja sa posetama' : '') : `${diff >= 0 ? '+' : ''}${diff} u odnosu na prošlu nedelju`;
    const top = l.topPlatform ? `, najviše preko ${PLATFORM_NAME[l.topPlatform] ?? l.topPlatform}` : '';
    const edge = `border-top:1px solid ${C.line};${i === sorted.length - 1 ? `border-bottom:1px solid ${C.line};` : ''}`;
    return `
      <tr>
        <td class="e-line" valign="top" style="${edge}padding:${T.space[3]}px 0;">
          <p class="e-ink" style="margin:0;font-family:${T.font.sans};font-size:15px;line-height:1.4;font-weight:600;color:${C.ink};">${esc(l.title)}</p>
          <p class="e-muted" style="margin:2px 0 0;font-family:${T.font.sans};font-size:13px;line-height:1.5;color:${C.secondary};">${esc(trend)}${esc(top)}</p>
        </td>
        <td class="e-line" align="right" valign="top" style="${edge}padding:${T.space[3]}px 0 ${T.space[3]}px ${T.space[4]}px;white-space:nowrap;">
          <span class="e-ink e-mono" style="font-family:${T.font.mono};font-size:18px;font-weight:500;color:${C.ink};">${l.thisWeek}</span><span class="e-muted" style="font-family:${T.font.sans};font-size:12px;color:${C.secondary};"> ${posetilaca(l.thisWeek)}</span>
        </td>
      </tr>`;
  }).join('');
  return BaseEmailLayout(`
    ${EmailHeading('Tvoja muzika prošle nedelje', { spaceAfter: 16 })}
    ${EmailText(`Ćao ${esc(data.username)}, ovako su prošle nedelje prošli tvoji smart linkovi.`, { spaceAfter: 24 })}
    ${EmailFigure(String(total), `${posetilaca(total)} ukupno`)}
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="margin:0 0 ${T.space[6]}px;border-collapse:collapse;">${rows}</table>
    ${EmailButton('Pogledaj detalje', `${BASE_URL}/dashboard`, { spaceAfter: 24 })}
    ${EmailText(`Brojimo jedinstvene posetioce, ne klikove. Izveštaj možeš da isključiš u ${EmailLink(`${BASE_URL}/settings#obavestenja`, 'Podešavanjima')}.`, { tone: 'support', spaceAfter: 24 })}
    ${EmailSignoff()}
  `, {
    category: 'Nedeljni izveštaj',
    title: 'Tvoja muzika prošle nedelje',
    preheader: `Prošle nedelje: ${total} ${posetilaca(total)} na tvojim linkovima.`,
    footerNote: 'Ovaj email dobijaš jer imaš smart link na Studio LeFlow.',
  });
}
