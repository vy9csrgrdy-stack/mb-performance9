# MB Performance – spletna platforma

Node.js (Express) + PostgreSQL. Stran je v slovenščini: registracija, prijava, vprašalnik, paketi, plačilo s kartico (Stripe), priprava za Flik, uporabniški račun, nakupovalni seznam, tedenske povratne informacije in administracija.

## 1. Lokalni zagon (neobvezno)
1. Namestite Node.js (različica 18 ali novejša) in PostgreSQL.
2. V PostgreSQL ustvarite prazno bazo `mbperformance`.
3. V mapi projekta: kopirajte `.env.example` v `.env` in izpolnite `DATABASE_URL`, `SESSION_SECRET`, `ADMIN_EMAIL`, `ADMIN_PASSWORD` (min. 12 znakov).
4. Ukazi: `npm install`, nato `npm start`. Odprite http://localhost:3000.
Ob zagonu se tabele, paketi in administrator ustvarijo samodejno.

## 2. Objava (GitHub + Render)
**GitHub:** ustvarite nov prazen repozitorij (zasebni), na strani kliknite "uploading an existing file" in povlecite vso vsebino mape (brez `node_modules` in brez `.env`), nato "Commit changes".
**Render:**
1. New → PostgreSQL → ustvarite bazo, kopirajte "Internal Database URL".
2. New → Web Service → povežite GitHub repozitorij.
3. Build Command: `npm install`  ·  Start Command: `npm start`
4. Environment: vnesite spremenljivke iz `.env.example` (`NODE_ENV=production`, `DATABASE_URL`, `SESSION_SECRET`, `BASE_URL` = naslov vaše strani na Renderju ali domene, `ADMIN_EMAIL`, `ADMIN_PASSWORD`, …).
5. Deploy. Administrator se prijavi na `/prijava` in nato odpre `/admin`.

## 3. Kartice (Stripe)
1. Račun na stripe.com, v Developers → API keys kopirajte Secret key v `STRIPE_SECRET_KEY` (najprej testni `sk_test_…`).
2. Developers → Webhooks → Add endpoint: URL `https://VAŠA-STRAN/webhook/stripe`, dogodki: `checkout.session.completed`, `checkout.session.async_payment_succeeded`, `checkout.session.async_payment_failed`, `checkout.session.expired`, `charge.refunded`. Signing secret kopirajte v `STRIPE_WEBHOOK_SECRET`.
3. Za prava plačila v Stripe dokončajte aktivacijo računa (podatki o podjetju in banki) in zamenjajte ključe z `sk_live_…`.
Dostop se odpre samo, ko strežnik prejme podpisano potrditev; stran uspeha sama ničesar ne odklene.

## 4. Flik – kaj še manjka
Flika NI mogoče izvesti brez ponudnika. Koraki:
1. Pogodba s ponudnikom spletnih Flik plačil (npr. Bankart ali banka, pri kateri imate poslovni račun) in prejem uradne tehnične dokumentacije ter dostopnih podatkov.
2. V `src/payments/flik.js` dopolnite `start()` (ustvari plačilo, vrne preusmeritveni URL) in `verifyWebhook()` (preveri podpis obvestila) natančno po dokumentaciji, nato `implemented` nastavite na `true`.
3. Nastavite `FLIK_ENABLED=true` in ostale `FLIK_*` spremenljivke.
4. Ponudniku nastavite URL obvestil: `https://VAŠA-STRAN/webhook/flik`.
Do takrat je Flik na strani viden kot "kmalu" in ni izbirljiv. Vračila za Flik niso implementirana (odvisna od ponudnika).

## 5. Pred javno objavo obvezno
- Dopolnite `src/config.js` (podatki podjetja, URL-ji družbenih omrežij) in označena mesta [DOPOLNITE] v `views/legal.ejs`; pravna besedila naj pregleda pravnik.
- Preverite kvalifikacije trenerja, dodajte fotografijo in predstavitev (`views/home.ejs`, razdelek `#trener`).
- Nastavite SMTP (e-pošta za pozabljeno geslo in kontaktni obrazec), sicer se sporočila samo izpišejo v log.
- Prehranske načrte pred objavo pregleda usposobljen strokovnjak (načrt se stranki prikaže šele, ko administrator označi "potrjeno").
- Preverite pravila o DDV, odstopu od pogodbe in hrambi podatkov.

## Struktura
`src/server.js` (poti), `src/payments/` (Stripe, Flik), `src/questions.js` (vprašalnik), `db/schema.sql`, `views/` (strani), `public/` (CSS, JS), `render.yaml`.
