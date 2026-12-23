# VEXTRO Messenger — audyt i dziennik prac (Muse, 2026-12-23)

Ten dokument zbiera wszystko, co zostało zrobione w sesji z Muse
2026-12-23, co trzeba jeszcze sprawdzić i najważniejsze informacje
o projekcie. Stan na koniec sesji: gałąź `mvp-hardening-and-ui`,
13 commitów lokalnych ponad `main`, drzewo robocze czyste,
**nic nie wypchnięte na GitHub** (push/PR tylko po akceptacji Borysa).

## Najważniejsze informacje

- Projekt: komunikator E2EE. Platformy docelowe: **webapp, Android,
  desktop**. Android jest pierwszym klientem MVP, ale weba i desktopa
  nie wolno projektować „poza" systemem (decyzja Borysa; skrypt
  `dev:web` celowo zachowany).
- Stack: Expo/React Native (Android), Fastify + WebSocket +
  PostgreSQL/Drizzle (relay), TypeScript (protokół), Rust + libsodium
  (`packages/crypto-rs`, fasada przez JNI/Expo module, docelowo WASM
  dla weba).
- Limit jednej wiadomości tekstowej: **5 000 znaków** (decyzja Borysa;
  dla porównania Telegram 4 096, Messenger ok. 20 000, WhatsApp
  ok. 65 536). Egzekwowany w kliencie, protokole (szyfrogram max
  32 768 znaków base64) i na relayu (ramka WebSocket max 64 KB).
- Kryptografia: tożsamość Ed25519, signed prekey i one-time prekeys
  X25519, sesja X3DH (3 DH, 4. z OPK), Double Ratchet, wiadomość
  XSalsa20-Poly1305 (`secretbox`), KDF BLAKE2b z etykietami domenowymi
  (własna konstrukcja, nie HKDF Signala), TOFU w obie strony,
  `MAX_SKIP = 1000`, fail-closed (brak modułu natywnego = brak wysyłki,
  nigdy jawny tekst).
- Status uczciwy: **„gotowe do testu akceptacyjnego", nie „działa"**.
  Kod TypeScript jest zweryfikowany; Rust, Kotlin/JNI i relay z bazą
  nigdy nie zostały uruchomione na tej maszynie (brak Cargo, Javy,
  Android SDK/NDK, Dockera).

## Co zostało zrobione (fazy 0–7 + dodatki)

### Faza 0 — porządek w workspace
Jeden lockfile pnpm, naprawione skrypty workspace, build serwera
(esbuild), `turbo.json` w formacie `tasks`, typecheck i testy
w pakietach, CI (`.github/workflows/ci.yml`: instalacja
`--frozen-lockfile` + `pnpm check`, później też joby `rust` i `relay`).

### Faza 1 — bridge Androida
Lokalny moduł Expo `apps/mobile/modules/vextro-crypto` (autolinking,
bez commitowania całego `android/`), Kotlin w pakiecie
`com.vextro.messenger` zgodnym z nazwami JNI Rusta, funkcje:
`createPrekeyBundle`, `initOutboundSession`, `initInboundSession`,
`encryptMessage`, `decryptMessage`, później dodane `sign`.
`build-android.sh` kopiuje `.so` do `jniLibs`; pliki `.so` w `.gitignore`.

### Faza 2 — bezpieczne przechowywanie
Sekrety prekeyów, stany sesji, historia odszyfrowanych wiadomości
i przypięte tożsamości TOFU w SecureStore (Android Keystore), duże
wartości dzielone na kawałki po 1500 znaków z manifestem integralności
(`ChunkedValue` w `packages/crypto`, wspólna logika dla web/desktop).
Migracja starego formatu przy pierwszym odczycie. W AsyncStorage
zostały tylko dane niesekretne. `clearKeys()` usuwa wszystkie OPK
dzięki rejestrowi identyfikatorów.

### Faza 3 — utwardzenie serwera + limit 5 000 znaków
Weryfikacja podpisu signed prekeya przy rejestracji, blokada cichej
podmiany `identityKey`, challenge auth ważny 60 s i jednorazowy,
rate limiting (30 auth/min/IP, 10 rejestracji/min/IP,
600 wiadomości/min/połączenie), limity długości pól, max 200 OPK
w paczce, logi bez ID kont. Testy bezpieczeństwa serwera.

### Faza 4 — niezawodność relaya
Naprawiony wyścig reconnectów, deduplikacja wiadomości (identyczna
ponowna wysyłka = ACK bez drugiej kopii; ten sam `messageId` z inną
treścią = `MESSAGE_ID_CONFLICT`), kolejka offline w kolejności czasu
z limitem 1 000 na odbiorcę (`RECIPIENT_QUEUE_FULL`), sygnał
`prekeys_low` przy ≤10 OPK (samo uzupełnianie OPK jeszcze
niezaimplementowane — wymaga nowej funkcji fasady Rust).

### Faza 5 — testy protokołu i kryptografii
Wspólne wektory `packages/crypto/test-vectors.json` czytane przez
testy TS i Rust, konwerter formatu fasady (`FacadeFormat`: Rust
snake_case ↔ protokół camelCase — naprawiony prawdziwy błąd formatu
w kliencie), fuzzing parsera protokołu (2 000 mutacji, deterministyczny),
testy negatywne Rust (uszkodzony szyfrogram, replay, nieważny podpis
paczki, sesja bez OPK, `message_number` ponad MAX_SKIP), CI uruchamia
`cargo test`.

### Interfejs Androida + prawdziwe E2EE
Lista rozmów z podglądem ostatniej wiadomości, czasem i badge
nieprzeczytanych; ekran rozmowy z dymkami, statusami dostarczenia
i polem pisania z limitem 5 000 znaków; ekran ustawień; panel
rejestracji/logowania (konto = klucze, nie hasło; kreator kroków;
ekran tożsamości z numerem bezpieczeństwa; logowanie podpisem
challenge'a). Wysyłanie i odbieranie E2EE podpięte pod UI: pobranie
paczki kluczy, TOFU, sesja X3DH, Double Ratchet, kolejka outbox,
potwierdzenia accepted/delivered, odszyfrowanie na urządzeniu.

### Audyt E2EE (`docs/E2EE_AUDIT.md`) i naprawy
Trzy ustalenia wysokie — wszystkie naprawione:
1. Brak limitu pomijanych kluczy (DoS) → `MAX_SKIP = 1000`.
2. Tożsamość przychodzącego nadawcy niewiązana z kontem →
   symetryczne TOFU przy odbiorze (commit `b618b4b`).
3. Brak bridge'a `sign` w Kotlinie + vault szukał modułu w złym
   rejestrze → dodane `sign` przez całą warstwę i ujednolicenie na
   `requireNativeModule` z Expo (commit `2807a78`).

Ustalenia średnie/niskie nadal otwarte: nagłówek ratcheta bez AD,
brak AD z tożsamościami w X3DH, OPK niekasowany po użyciu, brak
rotacji signed prekeya i uzupełniania OPK, dopuszczalne `ws://`,
brak paddingu/sealed sender/grup/multi-device/post-quantum,
brak zerowania sekretów w pamięci Rusta.

### Faza 6 — akceptacja MVP (przygotowana, niezaliczona)
Test akceptacyjny relaya `apps/server/acceptance.mjs` (dwóch
symulowanych klientów: rejestracja, logowanie podpisem, paczka
kluczy, dostarczenie, ACK, deduplikacja, kolejka offline),
`docker-compose.relay.yml` + `Dockerfile` serwera, job CI `relay`
z PostgreSQL, checklista dwóch urządzeń w `docs/MVP_ACCEPTANCE.md`.

### Faza 7 — gotowość wydawnicza (przygotowana)
Healthcheck `GET /health`, port z `PORT`, graceful shutdown,
`apps/server/.env.example`, backup bazy `apps/server/backup.sh`
(retencja 14), EAS production = AAB + submit na track internal,
checklista w `docs/RELEASE.md`.

### libsodium pod Androida (plan B)
`sodiumoxide` 0.2 domyślnie buduje snapshot libsodium ze źródeł
statycznie (zmienne: `SODIUM_LIB_DIR`, `SODIUM_SHARED`; nie ma
`SODIUM_STATIC`), więc `build-android.sh` może zadziałać bez ręcznej
budowy. Na wypadek porażki: `build-libsodium-android.sh` buduje
libsodium oficjalnymi skryptami dist-build pod arm64-v8a i x86_64,
a `build-android.sh` buduje każde ABI osobno i używa prebuilt
`libsodium.a` przez `SODIUM_LIB_DIR`, jeśli istnieje w `vendor/`.

### Audyt całego projektu (`docs/PROJECT_AUDIT.md`)
Werdykt: nie liczyć na działanie za pierwszym odpaleniem. Największe
ryzyko to budowa natywna (libsodium/NDK), potem kompilacja
Kotlin/JNI, testy Rust i relay z bazą. Przy okazji naprawione:
nieistniejąca ikona `logo.png` w `app.json` i podwójne `/ws`
w adresie relaya.

## Commity lokalne (gałąź `mvp-hardening-and-ui`)

| Hash | Opis |
| --- | --- |
| `ce88a54` | chore(workspace): porządek w workspace i CI |
| `158e6f6` | feat(android): natywny moduł Expo dla kryptografii Rust |
| `02fd160` | feat(mobile): bezpieczne przechowywanie sekretów i historii |
| `11dd209` | feat(server): utwardzenie relaya i niezawodność |
| `1114a58` | test(crypto): wektory testowe, fuzzing i limit MAX_SKIP |
| `f4954ee` | feat(mobile): interfejs czatu i wysyłanie E2EE |
| `5de3bf4` | feat(mobile): panel rejestracji i logowania |
| `2807a78` | fix(android): bridge sign i ujednolicenie modułu Expo |
| `857e545` | test(relay): akceptacja MVP i środowisko docker |
| `1347a2d` | chore(release): healthcheck, konfiguracja produkcyjna i checklista wydania |
| `b618b4b` | fix(crypto): symetryczne TOFU przy odbiorze sesji |
| `5a7c61b` | docs: audyt projektu i drobne poprawki konfiguracji |
| `a217b09` | build(android): plan B libsodium i budowa per ABI |

## Co trzeba sprawdzić (w kolejności)

1. **Push gałęzi i PR** — CI uruchomi `pnpm check`, `cargo test`
   i test akceptacyjny relaya z PostgreSQL. To najszybszy werdykt
   dla trzech z czterech niewiadomych.
2. **Budowa `.so`**: `cd packages/crypto-rs && ./build-android.sh`
   na maszynie z Rustem, cargo-ndk i NDK. Jeśli padnie na libsodium:
   `./build-libsodium-android.sh` (wymaga `ANDROID_NDK_HOME`
   i źródeł libsodium w `LIBSODIUM_SRC`), potem ponowić budowę.
3. **Budowa aplikacji**: `npx expo prebuild --platform android`,
   potem `npx expo run:android` — weryfikacja Kotlina, JNI
   i załadowania `libvextro_crypto_rs.so`.
4. **Relay lokalnie**: `docker compose -f docker-compose.relay.yml
   up --build -d`, migracje `db:push`, `node apps/server/acceptance.mjs`.
5. **Scenariusz dwóch urządzeń** z `docs/MVP_ACCEPTANCE.md`:
   rejestracja A i B, pierwsza wiadomość, odpowiedź, tryb samolotowy
   i kolejka offline, wiadomość 5 000 znaków, restart aplikacji,
   logi relaya bez treści i ID kont.
6. Dopiero po zaliczeniu 1–5: produkcyjny relay za TLS (`wss://`),
   domyślny adres relaya w aplikacji, Google Play Internal Testing
   według `docs/RELEASE.md`.

## Znane ograniczenia i dług

- Uzupełnianie one-time prekeys po `prekeys_low` — brak; wymaga
  funkcji fasady Rust generującej świeże OPK bez rotacji tożsamości.
- Rotacja tożsamości i signed prekeya — brak protokołu (relay celowo
  blokuje cichą podmianę klucza).
- Historia w chunkowanym SecureStore może zwolnić przy bardzo dużej
  liczbie wiadomości; docelowo zaszyfrowana baza (np. SQLCipher).
- Własne KDF (BLAKE2b) zamiast konstrukcji Signala — przed wydaniem
  publicznym audyt zewnętrzny.
- Adres relaya wpisywany ręcznie w aplikacji; brak produkcyjnego
  serwera z domyślnym `wss://`.
- Brak kopii zapasowej kluczy użytkownika — utrata telefonu to utrata
  konta (panel rejestracji o tym ostrzega).

## Weryfikacja wykonana w sesji

- `pnpm check` przechodził 6/6 po każdej fazie (typecheck
  mobile/server/crypto, testy, build serwera).
- Bundle Androida zbudowany przez `expo export --platform android`.
- Składnia skryptów bash i YAML CI sprawdzona.
- **Nie zweryfikowano**: kompilacji Rust i Kotlina, działania JNI,
  relaya z PostgreSQL, zachowania na urządzeniu. Te werdykty należą
  do CI po pushu i testu na dwóch urządzeniach.
