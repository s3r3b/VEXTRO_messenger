# Faza 7 — gotowość wydawnicza

## Relay (produkcja)

1. PostgreSQL 16 z osobnym użytkownikiem i silnym hasłem; `DATABASE_URL`
   tylko w środowisku, nigdy w repo (wzór: `apps/server/.env.example`).
2. Migracje przed startem: `pnpm --filter @vextro/server db:push`
   (docelowo wersjonowane migracje Drizzle zamiast push).
3. Relay za reverse proxy z TLS (Caddy/nginx): klienci łączą się `wss://`,
   port relaya (`PORT`, domyślnie 3001) nie jest wystawiony publicznie.
4. Healthcheck: `GET /health` zwraca 200 tylko przy działającej bazie —
   podpiąć pod load balancer / monitoring uptime.
5. Backup: `apps/server/backup.sh` w cronie co noc, kopie poza maszyną,
   retencja 14. Raz na kwartał test odtworzenia na pustej bazie.
6. Logi bez ID kont i treści (utrzymane w kodzie); rotacja logów po stronie
   hosta.

## Android (Google Play Internal Testing)

1. Zbuduj bibliotekę Rust: `packages/crypto-rs/build-android.sh`.
2. `npx expo prebuild --platform android` — sprawdź, czy moduł
   `vextro-crypto` i `jniLibs` są w projekcie.
3. Build produkcyjny AAB przez EAS (profil `production`, app-bundle,
   autoIncrement wersji):

   ```bash
   cd apps/mobile
   eas build --platform android --profile production
   eas submit --platform android --profile production   # track: internal
   ```

4. Klucz podpisywania trzyma EAS; kopia zapasowa keystore poza EAS jest
   obowiązkowa przed pierwszą publikacją.
5. Przed wysyłką do testerów: zaliczona faza 6 (docs/MVP_ACCEPTANCE.md),
   polityka prywatności pod URL-em, deklaracja bezpieczeństwa danych
   w Play Console (brak zbierania treści; metadane relaya opisane wprost).

## Przed wydaniem publicznym (poza MVP)

- Symetryczne TOFU przy odbiorze i safety numbers w rozmowie (audyt E2EE).
- Rotacja signed prekeya i uzupełnianie one-time prekeys.
- Domyślny produkcyjny adres relaya w aplikacji zamiast ręcznego wpisywania.
- Audyt zewnętrzny kryptografii; własna konstrukcja KDF wymaga przeglądu.
