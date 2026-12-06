// Česta pitanja - one list for both the homepage FAQ and the FAQPage
// structured data in SEO.tsx, so they can't drift apart.
// Copy rules: never a price ("pošaljite upit"), exactly 2 free revisions.
export const FAQ: Array<{ q: string; a: string }> = [
  {
    q: "Koliko košta snimanje ili mix?",
    a: "Zavisi od pesme i onoga što vam treba. Pošaljite upit - tačnu ponudu dobijate u roku od 24h.",
  },
  {
    q: "Da li moram da dođem sa gotovim tekstom?",
    a: "Da, obavezno. Sesija snimanja je tu da snimimo ono što si kreirao, ne da pišemo pesmu. Dođi potpuno spreman.",
  },
  {
    q: "Mogu li da dođem kao potpuni početnik?",
    a: "Tehnički da, ali ne preporučujemo. Studio je opremljen vrhunskom profesionalnom opremom. Ako si početnik, stekni iskustvo na pristupačnijoj opremi, pa kad si spreman - vrata su otvorena.",
  },
  {
    q: "Šta dobijam na kraju sesije?",
    a: "Zavisi od dogovorene usluge. Za snimanje dobijaš minimalno obrađen demo. Za snimanje + mix/master dobijaš demo spreman za dalju distribuciju.",
  },
  {
    q: "Koliko revizija je uključeno?",
    a: "Za sve usluge uključene su 2 besplatne revizije. Dodatne revizije se naplaćuju posebno.",
  },
  {
    q: "Kako da zakažem termin?",
    a: "Najbrže putem WhatsApp-a ili Instagram DM-a. Kontakt informacije su dostupne na stranici za kontakt na studioleflow.com/kontakt.",
  },
  {
    q: "Da li snimate samo vokal ili i instrumente?",
    a: "Primarno snimamo vokal. Za instrumentale i produkciju radimo custom bitove - žanrovi uključuju Hip-Hop, Pop, R&B, Trap i Balkan muziku.",
  },
];
