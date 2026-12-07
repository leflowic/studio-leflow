# LeFlow Live: uputstvo

LeFlow Live je VST3 plugin za master kanal. Izabranim klijentima šalje stereo miks uživo, preko linka `studioleflow.com/plugin/id/...`. Zvuk kroz plugin prolazi netaknut: u studiju čuješ isto što i bez njega.

## Kako radi

1. Producent se u pluginu prijavi **istim nalogom kao na sajtu**.
2. Plugin pokaže **do kada važi licenca** („Licenca važi do 7. 1. 2027. - još 31 dan“). Licencu daje Super Admin na sajtu: Admin → Korisnici → korisnik → **LeFlow Live licenca** (datum, ili brzo: 1 mesec / 3 meseca / 1 godina).
3. U „Ko sme da sluša“ producent pronađe klijente po imenu sa sajta i doda ih.
4. **Pokreni prenos**: izabrani dobijaju obaveštenje na sajtu (i push na telefonu) sa linkom.
5. Slušati mogu **samo izabrani, prijavljeni na svoj nalog**. Ko otvori link bez prijave, dobija poziv da se prijavi i vraća se na prenos. Ko nije na spisku, ne može da sluša. „Ukloni“ odmah prekida slušanje.

## Instalacija

1. Zatvori FL Studio i Cubase.
2. Pokreni **`dist\LeFlowLive-Setup-0.2.0.exe`** i prati korake (Windows traži administratorsku dozvolu).
3. **FL Studio:** Options → Manage plugins → **Find plugins**. **Cubase:** Studio → VST Plug-in Manager → **Rescan**.

Uklanjanje: Settings → Apps → LeFlow Live → Uninstall. Prijava ostaje zapamćena (šifrovana za tvoj Windows nalog) za sledeću instalaciju; „Odjava“ u pluginu je briše.

## Provera celog puta zvuka (prvi put, oko 5 minuta)

1. Na master kanalu stavi LeFlow Live **poslednji**, posle limitera, i pusti muziku. Mora normalno da se čuje.
2. Prijavi se u pluginu. Mora pisati da licenca važi.
3. Dodaj drugi svoj nalog (ili klijenta) u „Ko sme da sluša“ i klikni **Pokreni prenos**. Status: **„Uživo“** i link.
4. Na telefonu otvori obaveštenje (ili link), prijavi se tim drugim nalogom i pritisni **Slušaj**. Na telefonu „Uživo“, u pluginu „Slušaju: <ime>“. Ispod se vidi kašnjenje (obično 100-400 ms preko interneta), protok i „Stereo“.
5. Sa slušalicama pomeri instrument skroz levo: za manje od sekunde čuje se samo levo. Promena glasnoće stiže odmah.
6. Isključi internet na studijskom računaru dok svira: u studiju muzika **svira dalje**, plugin javlja „Veza prekinuta“, telefon „Pauzirano“. Vrati internet: oba se vraćaju na „Uživo“, sa istim linkom.

Poruke u pluginu:
- „Pogrešno korisničko ime ili lozinka“: isto kao na sajtu.
- „Ovaj nalog nema licencu“ / „Licenca je istekla“: produži je u adminu.
- „Prijava je istekla“: prijava traje 7 dana, prijavi se ponovo.

## Ako klijent ne može da se poveže

Neke mobilne mreže i strogi Wi-Fi blokiraju direktnu vezu, pa klijent ostaje na „Povezivanje“. Neka proba drugu mrežu. Trajno rešenje je TURN relej (`LIVE_TURN_URL`, `LIVE_TURN_USERNAME`, `LIVE_TURN_CREDENTIAL` u Railway-u).

## Ograničenja prototipa

- Do **10 slušalaca** istovremeno, svaki oko 260 kb/s studijskog upload-a.
- Novi deploy sajta prekida prenos. Plugin se sam vrati, ali sa **novim linkom** (izabrani dobijaju novo obaveštenje kad se prenos ponovo pokrene).
- Nalozi napravljeni samo preko Google-a nemaju lozinku: na sajtu „Zaboravljena lozinka“ postavi lozinku, pa se njom prijavi u plugin.
- Samo Windows build.

## Folder

```
LeFlow Live/
  dist/LeFlowLive-Setup-0.2.0.exe   installer (ovo se pokreće / šalje)
  src/                              kod plugina (C++ / JUCE)
  test/SmokeTest.cpp                test prenosa bez DAW-a
  installer/                        Inno Setup skripta, ikonica, slike, Uputstvo.txt
  build.ps1                         jedna komanda: zavisnosti, build, installer
  CMakeLists.txt, vcpkg*.json       build podešavanja
```

Installer stavlja `LeFlow Live.vst3` u `C:\Program Files\Common Files\VST3\` (tu ga traže FL Studio i Cubase), opciono i samostalnu aplikaciju za test, uputstvo u Start meni, i ima normalno uklanjanje kroz Windows Settings > Apps. Ako je FL Studio ili Cubase otvoren, traži da se zatvori pre instalacije.

## Nova verzija installera

Potrebno: Visual Studio 2026 sa C++ (MSVC), CMake i Inno Setup 6. Zatim:

```
powershell -ExecutionPolicy Bypass -File build.ps1
```

Rezultat je u `dist\`. Verzija se menja u `installer\leflow-live.iss` (`AppVersion`). Privremeni build fajlovi idu u `C:\lfbuild` namerno, van OneDrive-a.

Serverski deo i web plejer su u projektu sajta (`studioleflow`, `server/live-stream.ts` i `/plugin/id/:id`); tehnički opis je tamo u `docs/features/live-stream.md`.
