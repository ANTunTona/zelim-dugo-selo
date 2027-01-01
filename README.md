# Želim da Dugo Selo…

Neovisna građanska inicijativa. Cloudflare Workers + D1; statičko sučelje bez registracije.

## Razvoj i provjera

- Node.js 22.19+ (testovi koriste ugrađeni SQLite; testirani na Node.js 24).
- `npm ci` za instalaciju Wrangler alata.
- `npm test` za testiranje Worker API-ja i SQL migracije bez Cloudflare produkcije.
- `node --check public/app.js` i `node --check src/worker.js` za provjeru sintakse.
- **Oprez:** trenutačni `wrangler.jsonc` ima D1 binding s `remote: true`. Nemoj pokretati razvojni server ili pisati u bazu prije nego što odvojiš testni D1 binding od produkcijskog.
- Turnstile i administratorski ključ konfiguriraju se kao Worker Secrets, nikada u Git repozitoriju. Opcionalni `VOTER_SECRET` odvoji potpis tehničkog kolačića od Turnstile ključa; ako nije konfiguriran, koristi se postojeći Turnstile secret s odvojenim prefiksom potpisa.

## Što radi zaštita podrški

Prva podrška u pregledniku traži Turnstile provjeru s akcijom `proposal_support`. Worker izdaje potpisani nasumični identifikator u HttpOnly/Secure kolačiću (do godinu dana). U D1 se sprema samo SHA-256 sažetak identifikatora uz ID prijedloga. Jedinstveni primarni ključ i SQLite trigger osiguravaju atomsko spremanje i povećanje brojača jednom po prijedlogu. IP adresa nije u evidenciji podrški. Migracija 0003 dodaje kratkotrajnu evidenciju sažetaka iskorištenih Turnstile tokena kako bi se spriječilo ponovno korištenje čak i ako Siteverify privremeno prihvati isti token više puta. Istekle zapise aplikacija briše pri sljedećoj provjeri.

Ovo nije provjera identiteta građana: drugi preglednik, brisanje kolačića ili nova provjera mogu rezultirati još jednom podrškom. Dosadašnji zbirni brojevi ostaju nepromijenjeni, ali stare pojedinačne podrške nije moguće povezati s novim kolačićem. Po potrebi dodati Cloudflare rate limiting/WAF za javni POST i administraciju.

## Kontrolna lista prije objave

- [x] Dopuniti javnu projektnu e-mail adresu u odjeljku Privatnost i kontakt: `buildyourcity.croatia@gmail.com`.
- [ ] Potvrditi tko je organizator, rokove čuvanja prijedloga/backupova te postupak zahtjeva za uklanjanje. Tekst o privatnosti je tehnički nacrt, nije potvrda pravne usklađenosti.
- [ ] Rotirati `ADMIN_KEY` u Cloudflareu ako još nije zamijenjen potpuno novim ključem. U starijim commitovima javnog repozitorija bio je hardkodiran administratorski kod; ne koristiti ga ponovno. Ne zapisivati novi ključ u repo ni chat.
- [ ] Razmotriti privatni repozitorij, 2FA, ograničen GitHub pristup i zaštitu grane `main`.
- [ ] Pregledati/ukloniti preostale testne prijedloge putem administracije nakon potvrde vlasnika, ne brisati druge zapise.
- [ ] Pripremiti backup produkcijskog D1 (Cloudflare Dashboard → D1 ili Wrangler export); provjeriti da ga je moguće obnoviti. Backupovi se ne commitaju.
- [ ] Provjeriti primijenjene D1 migracije i odraditi migracije `0002_add_proposal_supports.sql` i `0003_prevent_turnstile_replay.sql` u odvojenoj testnoj bazi prije produkcije. Na postojećoj bazi migracija 0001 možda je već provedena; provjeriti stanje prije pokretanja migracija. Migracija 0002 ne resetira postojeće brojeve.
- [ ] Na testnom hostu provjeriti da Turnstile dopušta taj hostname i da se proposal_submit/proposal_support provjere uspješno izvršavaju. Isprobati slanje, moderiranje, prvi i sljedeći glas, osvježavanje, drugi preglednik, poništavanje filtera, CSV/JSON.
- [ ] Pregledati mobilni i desktop izgled s pravom fotografijom. Sezonska fotografija zasad ostaje; pripremiti autorsku, cjelogodišnju fotografiju kad je dostupna.
- [ ] Tek uz odobrenje vlasnika: primijeniti migracije 0002 i 0003 na produkciji **prije** deploya nove Worker verzije, zatim objaviti kod i statičke datoteke zajedno.
- [ ] Provesti kratki pilot s nekoliko stvarnih korisnika, pa pripremiti objavu u Facebook grupi.

Ako treba vratiti prethodnu verziju koda, ne briši tablicu podrški ni postojeće podatke. Stara verzija API-ja ne provodi novu deduplikaciju; rollback treba biti privremen, uz zaustavljenu mogućnost glasovanja ili drugi nadzor, dok se ne riješi problem.

Razvojne ovisnosti: Wrangler je zaključan na provjerenu verziju; privremeni override `miniflare/ws` uklanja sigurnosnu ranjivost tranzitivne ovisnosti. Provjeriti pri sljedećem ažuriranju.
