# Audyt E2EE — VEXTRO Messenger

Data: 2026-12-23. Zakres: `packages/crypto-rs` (Rust/libsodium), `packages/crypto`
(protokół i vault), klient Android (`apps/mobile`), relay (`apps/server`).
Audyt kodu, bez testu na urządzeniu i bez audytu zewnętrznego.

## Co szyfruje wiadomości

| Warstwa | Mechanizm | Uwagi |
| --- | --- | --- |
| Tożsamość | Ed25519 (libsodium `sign`) | Klucz długoterminowy, konwertowany do Curve25519 na potrzeby DH |
| Signed prekey | X25519, podpisany kluczem tożsamości | Podpis weryfikowany przez nadawcę i przez relay przy rejestracji |
| One-time prekeys | X25519, po 100 w paczce | Relay wydaje po jednym i usuwa go z bazy |
| Uzgodnienie sesji | X3DH: 3 DH, 4. DH gdy jest OPK | Struktura zgodna z Signal X3DH |
| KDF sesji i ratcheta | BLAKE2b (`generichash`) z etykietami domenowymi `VEXTRO-…-v1` | Nie HKDF/HMAC jak w Signalu; własna konstrukcja |
| DH w ratchecie | `box_::precompute` = HSalsa20(X25519) | Nie surowy X25519 jak w Signalu; spójne po obu stronach |
| Szyfrowanie wiadomości | XSalsa20-Poly1305 (`secretbox`), losowy 24-bajtowy nonce, osobny klucz na wiadomość | AEAD, integralność Poly1305 |
| Ratchet | Double Ratchet: łańcuchy symetryczne + DH ratchet przy zmianie kierunku | Klucze pominiętych wiadomości przechowywane do odszyfrowania poza kolejnością |
| Autoryzacja do relaya | Podpis Ed25519 challenge'a (60 s, jednorazowy) | Relay nie przyjmuje podmiany klucza tożsamości |
| Zaufanie do rozmówcy | TOFU: przypięcie klucza przy pierwszym kontakcie wychodzącym | Zmiana klucza blokuje wysyłkę |
| Przechowywanie sekretów | Android SecureStore (Keystore), duże wartości dzielone na kawałki | Historia odszyfrowanych wiadomości też w SecureStore |
| Transport | WebSocket; `wss://` zalecane, `ws://` dopuszczalne dla LAN | Relay widzi metadane i szyfrogram, nie treść |

Własności: poufność treści wobec relaya, integralność, forward secrecy w
obrębie sesji (klucze wiadomości kasowane po użyciu, łańcuch jednokierunkowy),
post-compromise security po DH ratchecie, ochrona przed replayem (stan
ratcheta + deduplikacja kopert), fail-closed (brak modułu natywnego = brak
wysyłki, nigdy jawny tekst).

## Ustalenia

### Wysokie

1. **Brak limitu pomijanych kluczy (DoS).** `skip_message_keys` generuje tyle
   kluczy, ile każe nagłówek (`message_number` / `previous_chain_length`).
   Złośliwy nadawca może wymusić miliardy iteracji i wyczerpanie pamięci
   odbiorcy. Signal ogranicza to do 1000. Klucze pominięte nigdy też nie
   wygasają.
2. **Tożsamość nadawcy przychodzącego nie jest wiązana z kontem.** *(Naprawione 2026-12-23: symetryczne TOFU przy odbiorze — klucz z wiadomości inicjującej jest przypinany do konta nadawcy i sprawdzany przy każdej kolejnej sesji.)* TOFU działa
   tylko przy wysyłce. Przy odbiorze klucz tożsamości z wiadomości inicjującej
   X3DH nie jest porównywany z przypiętym ani z kluczem zarejestrowanym dla
   konta nadawcy — relay (lub podszywacz) może podstawić własną sesję.
3. **Bridge `sign` nie istnieje w module Kotlin, a vault szuka modułu w
   `NativeModules`.** Moduł Expo wystawia 5 funkcji bez `sign`, a
   `CryptoVault.requireNativeModule` czyta `NativeModules.VextroCrypto`, podczas
   gdy usługi mobilne używają `requireNativeModule('VextroCrypto')` z Expo.
   Generowanie paczki i podpis challenge'a prawdopodobnie nie zadziałają na
   urządzeniu do czasu ujednolicenia.

### Średnie

4. **Nagłówek ratcheta nie jest uwierzytelniany jako AD.** `secretbox` nie ma
   associated data, więc nagłówek, nadawca, odbiorca i `messageId` nie są
   kryptograficznie związane z szyfrogramem. Manipulacja nagłówkiem kończy się
   błędem odszyfrowania, ale umożliwia DoS z pkt 1 i transplantację kopert.
5. **Brak AD z kluczami tożsamości w X3DH.** Signal wiąże sesję z
   `IK_A || IK_B`; tu KDF nie zawiera tożsamości, co osłabia odporność na
   unknown key-share.
6. **One-time prekey nie jest kasowany po użyciu po stronie odbiorcy.**
   Prywatny OPK zostaje w SecureStore, więc ponowne użycie wiadomości
   inicjującej odtwarza sesję; forward secrecy pierwszego kontaktu jest słabsze.
7. **Signed prekey i tożsamość nigdy nie rotują.** Brak protokołu rotacji;
   kompromitacja signed prekeya otwiera wszystkie przyszłe sesje do czasu
   ręcznego resetu. Uzupełnianie OPK po `prekeys_low` nie jest zaimplementowane.
8. **`ws://` bez szyfrowania transportu jest dopuszczalne.** Treść chroni E2EE,
   ale metadane i paczki kluczy lecą jawnie, a aktywny MITM może podstawić
   paczkę przy pierwszym kontakcie (TOFU przypnie klucz atakującego).

### Niskie / obserwacje

9. Własne KDF (BLAKE2b) i DH przez `precompute` zamiast konstrukcji Signala
   (HKDF-SHA256, surowy X25519). Nie znaleziono błędu, ale to kod
   nieprzebadany publicznie; zgodność z Signalem ułatwiłaby audyt.
10. Pierwszy łańcuch nadawcy wyprowadzany jest wprost z root key, bez DH
    z signed prekeyem odbiorcy jak w Double Ratchet Signala. Działa, odbiega
    od specyfikacji.
11. Brak zerowania sekretów w pamięci Rusta (`Vec<u8>` klonowane bez
    `zeroize`), brak paddingu wiadomości (relay widzi długość), brak sealed
    sender (relay zna nadawcę i odbiorcę), brak grup i multi-device,
    brak post-quantum (PQXDH).
12. Stan sesji i historia w SecureStore dzielonym na kawałki: integralność
    wykrywana manifestem, ale bez uwierzytelnienia zapisu poza Keystore.

## Rekomendowana kolejność napraw

1. Limit `MAX_SKIP = 1000` i wygasanie kluczy pominiętych (pkt 1).
2. Wiązanie tożsamości przychodzącej z TOFU/kontem (pkt 2) i ujednolicenie
   bridge'a + dodanie `sign` (pkt 3) — bez tego MVP na urządzeniu nie ruszy.
3. Kasowanie OPK po użyciu (pkt 6), wymuszenie `wss://` poza LAN (pkt 8).
4. AD w X3DH i uwierzytelnienie nagłówka — wymaga zmiany formatu, zrobić
   przed wydaniem, razem z wersjonowaniem protokołu.
5. Rotacja signed prekeya i uzupełnianie OPK (pkt 7).
