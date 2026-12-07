# LeFlow Live: uputstvo

LeFlow Live je VST3 plugin koji ide na master kanal. Klijentu šalje stereo miks uživo, preko linka `studioleflow.com/plugin/id/...`. Kroz plugin zvuk prolazi netaknut: u studiju čuješ isto što i bez njega, a klijent dobija kopiju.

## 1. Jednom: ključ za prenos na serveru

Plugin sme da pokrene prenos samo ako zna tajni ključ.

1. Smisli dugačak nasumičan ključ, na primer 30 ili više slova i brojeva.
2. U Railway-u otvori servis sajta → **Variables** → dodaj `LIVE_STREAM_KEY` = taj ključ.
3. Sačekaj da se sajt ponovo pokrene, obično minut-dva.

## 2. Instalacija plugina

1. Uzmi fajl **`LeFlow Live.vst3`**. Posle build-a je u `C:\lfbuild\plugin\LeFlowLive_artefacts\Release\VST3\`.
2. Kopiraj ceo `LeFlow Live.vst3` u **`C:\Program Files\Common Files\VST3\`**. Windows traži administratorsku dozvolu, potvrdi.
3. **FL Studio:** Options → Manage plugins → **Find plugins**. LeFlow Live se pojavljuje pod efektima (Studio LeFlow).
4. **Cubase:** Studio → VST Plug-in Manager → **Rescan**, ili samo ponovo pokreni Cubase.

## 3. Pokretanje prenosa

1. Na **master kanalu** stavi LeFlow Live kao **poslednji** efekat, posle limitera. Klijent tako čuje tačno ono što ti čuješ.
2. Otvori plugin. Prvi put upiši:
   - **Server:** `https://studioleflow.com` (već je upisano)
   - **Ključ za prenos:** isti ključ kao `LIVE_STREAM_KEY` u Railway-u
   Oba polja se pamte i za sledeće projekte.
3. Klikni **Pokreni prenos**. Status pređe iz „Povezivanje“ u **„Uživo“** i pojavi se link.
4. Klikni **Kopiraj link** i pošalji ga klijentu (WhatsApp, poruka...).
5. Kad završiš, klikni **Zaustavi prenos**. Klijentu piše „Studio je zaustavio prenos“.

Svako pokretanje pravi novi link. Projekat koji kasnije otvoriš nikad ne pokreće prenos sam od sebe.

## 4. Provera celog puta zvuka (prvi put, oko 5 minuta)

1. **Master → plugin:** pusti bilo šta u DAW-u. Ako i dalje normalno čuješ zvuk, plugin propušta zvuk kako treba.
2. **Plugin → server:** klikni Pokreni prenos. Status mora biti **„Uživo“** i mora se pojaviti link.
   - „Pogrešan ključ za prenos“: ključ u pluginu nije isti kao u Railway-u.
   - „Prenos nije podešen na serveru“: `LIVE_STREAM_KEY` nije dodat u Railway.
   - Stoji na „Veza prekinuta, ponovo se povezujem“: računar nema internet ili je adresa servera pogrešna.
3. **Server → telefon:** otvori link na telefonu i pritisni **Slušaj**.
   - Na telefonu status pređe u **„Uživo“**, a u pluginu piše **„1 slušalac“**.
   - Ispod se vidi **Kašnjenje** (obično 100-400 ms preko interneta), **Protok** i **Zvuk: Stereo**.
4. **Stereo i promene uživo:** stavi slušalice na telefon i u DAW-u pomeri neki instrument skroz levo. Za manje od sekunde mora da se čuje samo u levoj slušalici. Pojačaj ili utišaj vokal i promena mora da stigne odmah.
5. **Prekid interneta:** isključi Wi-Fi ili kabl na studijskom računaru dok svira.
   - U studiju muzika **svira dalje bez prekida**.
   - Plugin pokaže „Veza prekinuta, ponovo se povezujem“, a telefon „Pauzirano“.
   - Vrati internet. Za par sekundi oba se vrate na „Uživo“, sa **istim linkom**.

## Ako klijent ne može da se poveže

Neke mobilne mreže i strogi Wi-Fi blokiraju direktnu vezu. Tada klijent ostaje na „Povezivanje“. Brzo rešenje: neka klijent proba preko druge mreže (Wi-Fi umesto mobilnog ili obrnuto). Trajno rešenje je TURN relej server: u Railway dodaj `LIVE_TURN_URL`, `LIVE_TURN_USERNAME` i `LIVE_TURN_CREDENTIAL`.

## Ograničenja prototipa

- Do **10 slušalaca** po prenosu. Svaki troši oko 260 kb/s studijskog upload-a.
- Restart sajta (novi deploy) prekida prenos. Plugin se sam ponovo poveže, ali dobija **novi link**.
- Samo Windows build za sada. Mac bi trebalo napraviti na Mac-u, jer kod jeste cross-platform.
- Ključ se čuva kao običan tekst u `%APPDATA%\Studio LeFlow\LeFlowLive.settings`.

## Build (za programera)

Potrebno: Visual Studio 2026 sa C++ (MSVC), CMake 3.25+ i git.

```bat
cd plugin
"C:\Program Files\Microsoft Visual Studio\18\Community\VC\vcpkg\vcpkg.exe" install --triplet x64-windows-static --x-install-root=C:/lfbuild/vcpkg_installed
cmake -S . -B C:/lfbuild/plugin -G "Visual Studio 18 2026" -A x64 ^
  -DCMAKE_PREFIX_PATH=C:/lfbuild/vcpkg_installed/x64-windows-static ^
  -DVCPKG_TARGET_TRIPLET=x64-windows-static
cmake --build C:/lfbuild/plugin --config Release --target LeFlowLive_VST3 LeFlowLive_Standalone
```

Build fajlovi idu van OneDrive-a (`C:\lfbuild`) namerno, da se stotine MB privremenih fajlova ne sinhronizuju. Tehnički opis je u `docs/features/live-stream.md`.
