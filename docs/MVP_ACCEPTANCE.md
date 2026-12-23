# Faza 6 — akceptacja MVP

Cel: udowodnić, że dwie instalacje aplikacji wymieniają wiadomości E2EE przez
relay, także offline, bez utraty i bez duplikatów.

## Część A — relay (automatyczna)

Wymaga Dockera albo PostgreSQL. Na maszynie z Dockerem:

```bash
docker compose -f docker-compose.relay.yml up --build -d
# migracje (raz, przy pustej bazie):
DATABASE_URL=postgres://vextro:vextro-dev@127.0.0.1:5432/vextro \
  pnpm --filter @vextro/server db:push
cd apps/server && node acceptance.mjs
```

Test `acceptance.mjs` sprawdza: rejestrację dwóch kont, logowanie podpisem
challenge'a, wydanie paczki z one-time prekeyem, dostarczenie online,
potwierdzenia accepted/delivered, deduplikację ponownej wysyłki i kolejkę
offline po ponownym połączeniu. Ten sam test działa w CI (job `relay`)
z usługą PostgreSQL.

## Część B — dwa urządzenia Android (ręczna)

Wymaga maszyny z Rustem, Javą i Android SDK/NDK oraz dwóch urządzeń albo
emulatorów w tej samej sieci co relay.

Przygotowanie:

```bash
cd packages/crypto-rs && ./build-android.sh
cd ../../apps/mobile && npx expo prebuild --platform android
npx expo run:android   # na obu urządzeniach
```

Scenariusz:

1. Urządzenie A: utwórz konto, zapisz ID i numer bezpieczeństwa.
2. Urządzenie B: utwórz konto, zapisz ID.
3. A dodaje B po ID i wysyła „cześć” — status przechodzi kolejka → wysłana →
   dostarczona; B widzi wiadomość i nową rozmowę.
4. B odpowiada — A widzi odpowiedź (DH ratchet w drugą stronę).
5. B włącza tryb samolotowy; A wysyła 3 wiadomości; B wyłącza tryb —
   wszystkie 3 docierają w kolejności, bez duplikatów.
6. A wysyła wiadomość 5 000 znaków — przechodzi; 5 001 znaków jest
   zablokowane licznikiem.
7. Restart aplikacji na A i B — historia i sesje zachowane, kolejna wiadomość
   działa bez ponownej rejestracji (logowanie podpisem challenge'a).
8. Logi relaya nie zawierają treści wiadomości ani ID kont.

## Kryteria zaliczenia

- Część A przechodzi w całości lokalnie albo w CI.
- Scenariusz B przechodzi bez błędów odszyfrowania i bez utraty wiadomości.
- Każdy punkt niespełniony wraca jako osobne zadanie z logiem błędu;
  faza 6 nie jest zaliczona na podstawie samego kodu.
