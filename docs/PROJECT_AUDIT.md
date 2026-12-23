# Audyt całego projektu — czy to zadziała po odpaleniu?

Data: 2026-12-23. Zakres: klient Android, moduł Rust, relay, baza, CI, UI.

## Werdykt

**Nie licz na to, że zadziała za pierwszym razem.** Kod jest kompletny
i spójny na poziomie TypeScript (typecheck, testy, bundle), ale trzy rzeczy
nigdy nie zostały skompilowane ani uruchomione: biblioteka Rust na Androida,
moduł Kotlin i relay z prawdziwą bazą. Statystycznie pierwsza próba
zatrzyma się na budowie natywnej, nie na logice aplikacji.

## Co jest zweryfikowane

- `pnpm check` 6/6: typecheck mobile/server/crypto, testy protokołu,
  bezpieczeństwa relaya, fuzzing parsera, build serwera.
- Bundle Androida (Hermes) buduje się przez `expo export`.
- Przepływy w kodzie są domknięte: rejestracja, logowanie podpisem,
  X3DH + Double Ratchet w obie strony, kolejka offline, potwierdzenia,
  deduplikacja, TOFU w obie strony, limit 5 000 znaków, MAX_SKIP.

## Ryzyka uruchomienia, od najwyższego

1. **Linkowanie libsodium na Androidzie.** `sodiumoxide` wymaga biblioteki
   C libsodium; `cargo ndk build` może nie znaleźć jej dla arm64/x86_64
   i budowa `.so` padnie. To najczęstszy punkt awarii takich projektów.
   Rozwiązanie: budowa libsodium pod NDK i statyczne linkowanie albo
   przejście na czysty Rust (np. `dryoc`/`crypto_box` + `ed25519-dalek`),
   co zmienia formaty i wymaga migracji protokołu.
2. **Kompilacja Kotlina i JNI.** Moduł Expo nie był kompilowany; sygnatury
   JNI wyglądają poprawnie, ale jeden błąd nazwy/typu wyjdzie dopiero
   w Gradle albo jako `UnsatisfiedLinkError` przy starcie.
3. **Testy Rust.** Nowe testy fasady (sign, MAX_SKIP, replay) nie były
   uruchomione; możliwy drobny błąd kompilacji w kodzie testowym.
4. **Relay z bazą.** Test akceptacyjny nie był uruchomiony; migracje przez
   `db:push` i zapytania Drizzle mogą wymagać poprawek.
5. **Drobiazgi znalezione w audycie i naprawione od razu:** brakujący plik
   ikony w `app.json` (`logo.png` nie istniał) i podwójne `/ws` w adresie
   relaya, gdy użytkownik poda pełny URL.

## Realny scenariusz pierwszego uruchomienia

1. Relay w Dockerze + migracje + `acceptance.mjs` — 30–60 minut, możliwe
   drobne poprawki SQL/Drizzle.
2. Budowa `.so` — od 15 minut (jeśli libsodium się zlinkuje) do kilku godzin
   (jeśli trzeba budować libsodium pod NDK albo zmieniać bibliotekę).
3. `expo prebuild` + `run:android` — możliwe poprawki Gradle/Kotlin.
4. Dwa urządzenia: rejestracja, pierwsza wiadomość, odpowiedź, offline —
   logika wygląda na domkniętą, ale pierwszy kontakt to miejsce, gdzie
   wychodzą błędy formatów między warstwami.

Po przejściu tych kroków wysyłanie wiadomości powinno działać; architektura
nie ma znanej luki, która by to uniemożliwiała. Do tego czasu status brzmi:
**gotowe do testu akceptacyjnego, nie „działa”**.
