# Flowline: uputstvo

Flowline je VST3 plugin za master kanal. Izabranim klijentima šalje stereo miks uživo, preko linka `studioleflow.com/flowline/...`. Zvuk kroz plugin prolazi netaknut: u studiju čuješ isto što i bez njega.

## Kako radi

1. Producent se u pluginu prijavi **istim nalogom kao na sajtu**.
2. Plugin pokaže **do kada važi licenca** („Licenca važi do 7. 1. 2027. - još 31 dan“). Licencu daje Super Admin na sajtu: Admin → Korisnici → korisnik → **Flowline licenca** (datum, ili brzo: 1 mesec / 3 meseca / 1 godina).
3. U „Ko sme da sluša“ producent pronađe klijente po imenu sa sajta i doda ih.
4. **Pokreni prenos**: izabrani dobijaju obaveštenje na sajtu (i push na telefonu) sa linkom.
5. Slušati mogu **samo izabrani, prijavljeni na svoj nalog**. Ko otvori link bez prijave, dobija poziv da se prijavi i vraća se na prenos. Ko nije na spisku, ne može da sluša. „Ukloni“ odmah prekida slušanje.

## Jezik

Plugin i stranica za slušanje su na engleskom, a srpski je izbor. Pri prvom pokretanju plugin pita „English / Srpski“, a isto pita i stranica pri prvom otvaranju linka. Kasnije se jezik menja dugmetom gore desno. Izbor se pamti posebno na računaru producenta i u browseru klijenta.

## Šta još ima u pluginu

- **Izlaz ka slušaocima**: merač levo/desno pokazuje šta tačno ide klijentima (crveno = preblizu 0 dB).
- **Kvalitet**: 128 / 192 / 256 / 320 kb/s. Ako je internet u studiju spor, izaberi manje. Menja se i dok prenos traje.
- **Jedan računar po licenci**: prvi računar na kom pokreneš prenos postaje vezan. Na drugom plugin nudi „Prebaci licencu na ovaj računar“ (jednom u 30 dana); ranije može samo studio, u adminu (Korisnici -> Odveži računar). Proba je jednom po osobi (proverava nalog, računar i email) i ne može da se prebaci na drugi računar.
- **Besplatna proba**: nalog koji nikad nije imao licencu posle prijave vidi dugme „Pokreni besplatnu probu“ (sat vremena, jednom, vreme kreće tek na klik; prenos se sam prekida kad istekne). Posle toga licenca kao i obično.
- **Lossless, 24-bit**: nekompresovan zvuk na sample rate-u projekta (bez resamplovanja), za slušaoce koji ga uključe na stranici. Oko 2,3 Mb/s upload-a po slušaocu na 48 kHz. Ostali i dalje slušaju Opus iznad; ko ne stiže, automatski prelazi na Opus bez prekida.
- **Utišaj za slušaoce**: klijenti privremeno ne čuju ništa (npr. dok preslušavaš nešto što ne treba da čuju), prenos ostaje otvoren. U studiju se ništa ne menja.
- **Poruka slušaocima**: kratka poruka koja se pojavi klijentu na ekranu, npr. „Sad ide verzija B“. „Ukloni“ je skida.
- **Komentari**: klijent sa telefona pošalje komentar („vokal malo glasnije“), stiže ti u plugin sa imenom i vremenom.
- **Nedavno**: poslednji pozvani klijenti, jednim klikom ih dodaješ ponovo.
- Tajmer trajanja prenosa i oznaka „sluša“ / „pozvan“ pored svakog klijenta.

Klijent na stranici ima jačinu zvuka i dugme za utišavanje (pamti se), merač, tajmer, tvoju poruku i polje za komentar.

## Instalacija

1. Zatvori FL Studio i Cubase.
2. Pokreni **`dist\Flowline-Setup-0.7.0.exe`** i prati korake (Windows traži administratorsku dozvolu).
3. **FL Studio:** Options → Manage plugins → **Find plugins**. **Cubase:** Studio → VST Plug-in Manager → **Rescan**.

Uklanjanje: Settings → Apps → Flowline → Uninstall. Prijava ostaje zapamćena (šifrovana za tvoj Windows nalog) za sledeću instalaciju; „Odjava“ u pluginu je briše.

## Provera celog puta zvuka (prvi put, oko 5 minuta)

1. Na master kanalu stavi Flowline **poslednji**, posle limitera, i pusti muziku. Mora normalno da se čuje.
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

- Do **10 slušalaca** istovremeno, svaki oko 260 kb/s studijskog upload-a (na lossless-u oko 2,3 Mb/s).
- Novi deploy sajta prekida prenos. Plugin se sam vrati, ali sa **novim linkom** (izabrani dobijaju novo obaveštenje kad se prenos ponovo pokrene).
- Nalozi napravljeni samo preko Google-a nemaju lozinku: na sajtu „Zaboravljena lozinka“ postavi lozinku, pa se njom prijavi u plugin.
- Samo Windows build.

## Folder

```
Flowline/
  dist/Flowline-Setup-0.7.0.exe   installer (ovo se pokreće / šalje)
  src/                              kod plugina (C++ / JUCE)
  test/SmokeTest.cpp                test prenosa bez DAW-a
  installer/                        Inno Setup skripta, ikonica, slike, Uputstvo.txt
  build.ps1                         jedna komanda: zavisnosti, build, installer
  CMakeLists.txt, vcpkg*.json       build podešavanja
```

Installer stavlja `Flowline.vst3` u `C:\Program Files\Common Files\VST3\` (tu ga traže FL Studio i Cubase), opciono i samostalnu aplikaciju za test, uputstvo u Start meni, i ima normalno uklanjanje kroz Windows Settings > Apps. Ako je FL Studio ili Cubase otvoren, traži da se zatvori pre instalacije.

## Nova verzija installera

Potrebno: Visual Studio 2026 sa C++ (MSVC), CMake i Inno Setup 6. Zatim:

```
powershell -ExecutionPolicy Bypass -File build.ps1
```

Rezultat je u `dist\`. **Verzija se menja na jednom mestu**: `project(LeFlowLive VERSION x.y.z)` u `CMakeLists.txt` - odatle je čitaju plugin (podaci o fajlu, VST3 opis, verzija koju šalje sajtu) i installer (`build.ps1` je prosleđuje Inno Setup-u). Slike za installer i ikonu pravi `installer\art\make-art.py` (logo sa sajta, antracit i hrast); pokrenite ga ponovo samo ako se menja brend. Privremeni build fajlovi idu u `C:\lfbuild` namerno, van OneDrive-a.

Serverski deo i web plejer su u projektu sajta (`studioleflow`, `server/live-stream.ts` i `/flowline/:id`); tehnički opis je tamo u `docs/features/live-stream.md`.
