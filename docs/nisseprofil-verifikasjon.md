# Verifikasjon av nisseprofil

Dato: 10. november 2026.

Brukerflyten er oversikt/smaking → felles privat profil → lagring og valgfrie oppfølginger → servergenerert nissekommentar på resultatlisten.

## Verifisert

- Produksjonsbygg (`npm run build`) og ESLint (`npm run lint`). Bygget har fortsatt et varsel om JavaScript-pakke over 500 kB.
- Totalt 11 API-, database- og katalogtester består (`npm test`). API-testene kjører de faktiske HTTP-handlerne og Supabase-klienten med simulerte nettverkssvar. De kontrollerer autentisering, vertstilgang, at alle deltakere må ha vurdert ølet, serverberegnede vinnere, korrekte gjennomsnitt, identitet ved like navn, privat lydrespons uten rå profiler, utelatelse av grenser fra oppfølging, kvote og frigivelse ved AI-feil.
- Databasetestene bruker ekte, midlertidig PostgreSQL med `authenticated`-/`anon`-roller og samme `auth.uid()`-semantikk. De kjører hele migrasjonen og tester eiertilgang, avvisning av andre brukere/vert/anonym, eierskifte, ugyldige svar, samtidige reservasjoner, utløpt reservasjon, tospørsmålsgrense, skrivebeskyttede AI-spørsmål og atomisk lagring/tømming.
- Playwright og lokal Vite-server er kjørt med utvidede rettigheter. Ni nettleserforløp dekker 1440 × 900, 390 × 844 og 320 × 740. Tom og delvis profil, lagring/oppfriskning, to oppfølginger, redigering, grensefelt, samme profil i to forskjellige smakinger, isolasjon mellom testbrukere, tømming, lagringsfeil med bevarte svar, hopp over, lydavspilling og vertstilgang er kontrollert. Profilen har ingen horisontal overflyt på disse breddene. Ingen JavaScript-sidefeil ble registrert i hovedforløpet.
- De faktiske lokale HTTP-rutene svarer 401 uten innlogging, 405 på GET og `Cache-Control: no-store` på feilrespons. Produksjonsbundelen er kontrollert for fravær av AI-provideradresse og referanser til serverhemmeligheter.
- Skjermbilder er visuelt gjennomgått: [desktop](screenshots/profile-desktop.png), [mobil](screenshots/profile-mobile.png), [320 px](screenshots/profile-narrow.png).

## Avgrensninger og produksjonsoppsett

Nettleserforløpene bruker lokal lagring, eksempelspørsmål og testlyd. API-testene bruker simulerte OpenAI-/Supabase-svar; ekte modellkall, norsk uttale, humor og faktisk tokenforbruk er ikke prøvd. Lokale PostgreSQL-tester erstatter ikke en kontroll av prosjektets Data API etter utrulling.

Migrasjonen er levert som fil, men er ikke kjørt mot produksjonsdatabasen. Servernøklene `SUPABASE_SECRET_KEY` og `OPENAI_API_KEY` mangler i det tilgjengelige `.env.local`. De må konfigureres i servermiljøet før ekte AI-bruk. Ingen produksjonsdata eller deploy er endret.

Standardmodellene følger [OpenAIs dokumenterte lydgrensesnitt](https://developers.openai.com/api/docs/guides/audio-chat-completions) og [strukturerte svar](https://developers.openai.com/api/docs/guides/structured-outputs). Profiltilgang håndheves gjennom [Supabase RLS](https://supabase.com/docs/guides/database/postgres/row-level-security).
