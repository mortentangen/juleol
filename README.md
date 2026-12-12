# React + TypeScript + Vite

This template provides a minimal setup to get React working in Vite with HMR and some ESLint rules.

Currently, two official plugins are available:

- [@vitejs/plugin-react](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react) uses [Babel](https://babeljs.io/) (or [oxc](https://oxc.rs) when used in [rolldown-vite](https://vite.dev/guide/rolldown)) for Fast Refresh
- [@vitejs/plugin-react-swc](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react-swc) uses [SWC](https://swc.rs/) for Fast Refresh

## React Compiler

The React Compiler is not enabled on this template because of its impact on dev & build performances. To add it, see [this documentation](https://react.dev/learn/react-compiler/installation).

## Expanding the ESLint configuration

If you are developing a production application, we recommend updating the configuration to enable type-aware lint rules:

```js
export default defineConfig([
  globalIgnores(['dist']),
  {
    files: ['**/*.{ts,tsx}'],
    extends: [
      // Other configs...

      // Remove tseslint.configs.recommended and replace with this
      tseslint.configs.recommendedTypeChecked,
      // Alternatively, use this for stricter rules
      tseslint.configs.strictTypeChecked,
      // Optionally, add this for stylistic rules
      tseslint.configs.stylisticTypeChecked,

      // Other configs...
    ],
    languageOptions: {
      parserOptions: {
        project: ['./tsconfig.node.json', './tsconfig.app.json'],
        tsconfigRootDir: import.meta.dirname,
      },
      // other options...
    },
  },
])
```

You can also install [eslint-plugin-react-x](https://github.com/Rel1cx/eslint-react/tree/main/packages/plugins/eslint-plugin-react-x) and [eslint-plugin-react-dom](https://github.com/Rel1cx/eslint-react/tree/main/packages/plugins/eslint-plugin-react-dom) for React-specific lint rules:

```js
// eslint.config.js
import reactX from 'eslint-plugin-react-x'
import reactDom from 'eslint-plugin-react-dom'

export default defineConfig([
  globalIgnores(['dist']),
  {
    files: ['**/*.{ts,tsx}'],
    extends: [
      // Other configs...
      // Enable lint rules for React
      reactX.configs['recommended-typescript'],
      // Enable lint rules for React DOM
      reactDom.configs.recommended,
    ],
    languageOptions: {
      parserOptions: {
        project: ['./tsconfig.node.json', './tsconfig.app.json'],
        tsconfigRootDir: import.meta.dirname,
      },
      // other options...
    },
  },
])
```

## Vinmonopolet

Under «Legg til øl» kan du søke i Vinmonopolets katalog eller lime inn en produktlenke. Opplysningene kan endres før lagring; manglende informasjon fylles inn manuelt. Oppslagene bruker nettstedets `vmpws/v3`-endepunkter via `/api/vinmonopolet` (en Vercel Function i produksjon og en Vite-middleware ved lokal utvikling). Disse endepunktene er ikke Vinmonopolets dokumenterte Open-API og kan endres. Produktbildet lagres som en lenke til Vinmonopolet, slik som øvrige bilde-URL-er i appen.

Kjør katalogtestene med `npm test` (krever Node.js med innebygd TypeScript-støtte).

## Lokal utvikling

Start appen med `npm run dev`. I utviklingsmodus velger du én av fire testbrukere på innloggingssiden. Smakinger, øl og vurderinger lagres i nettleserens lokale lagring og deles mellom testbrukerne i samme nettleser. De sendes ikke til Supabase. Slett nettstedets lokale lagring for å nullstille testdataene. I produksjonsbygget brukes fortsatt Google-innlogging og Supabase.

## Nisseprofil og personlige kommentarer

«Min nisseprofil» åpnes fra oversikten eller en smaking. De fire spørsmålene og grensefeltet er valgfrie. Én profil følger brukerens innloggingsidentitet mellom alle smakinger. «Få et oppfølgingsspørsmål» lagrer selve spørsmålet. Arrangøren og gjester som har blitt med i en åpen smaking, får spørsmål basert på svarene i skjemaet. Profilen har plass til to oppfølgingsspørsmål. «Lag nytt spørsmål» erstatter det valgte spørsmålet og tømmer svaret når det nye spørsmålet er klart. «Lagre profil» lagrer svarene og gjør dem tilgjengelige for nye nissekommentarer. «Tøm profilen» tømmer både grunnsvar, oppfølgingssvar og grenser i én transaksjon. Tidligere kommentarer endres ikke, og oppfølgingsspørsmålene beholdes.

Profiler ligger separat fra de offentlige navnene/avatarene. Bare eieren kan lese og endre svar fra klienten. Bare arrangøren kan starte nissegenerering. Serveren henter vurderinger og profiler for den aktuelle smakingen. Arrangørens resultatliste viser nissen ved ølet eller utmerkelsen. Nissen leser opp kommentaren når talelyden er klar. Arrangøren kan trykke på nissen ved et øl for å lage en ny kommentar og opplesing. Serveren beregner også vinnere av utmerkelser og kobler personene med bruker-ID. Grensefeltet brukes som begrensninger i kommentarene og sendes ikke til modellen for oppfølgingsspørsmål.

Før produksjonsbruk:

1. Kjør `supabase/migrations/20261110204116_nisse_profiles.sql` mot eksisterende Supabase-prosjekt. Dette er en tilleggsmigrasjon til eksisterende skjema og SQL-filer i roten, ikke en full bootstrap av en tom database.
2. Konfigurer `SUPABASE_SECRET_KEY` (server secret key eller eldre `service_role`-nøkkel). `SUPABASE_URL` og `SUPABASE_PUBLISHABLE_KEY` kan settes separat. Serveren støtter også eksisterende `VITE_SUPABASE_URL` og `VITE_SUPABASE_PUBLISHABLE_KEY`. Hemmelige nøkler skal aldri ha `VITE_`-prefiks.
3. Bruk de ventende migrasjonene før du prøver nissekommentarer mot et virkelig Supabase-prosjekt. Produksjonsbygget kjører migrasjonene automatisk. Preview-bygget hopper over dette steget.
4. Prøv kommentarer og oppfølgingsspørsmål med testprofiler før arrangementet.

Velg leverandør med `AI_PROVIDER` under **Project Settings → Environment Variables** i Vercel. Sett `AI_FOLLOWUP_PROVIDER` hvis oppfølgingsspørsmålene skal bruke en egen leverandør. Når variabelen mangler, bruker også oppfølgingsspørsmålene `AI_PROVIDER`. Velg riktig miljø og kjør en ny deploy etter endringer. [Vercels veiledning for miljøvariabler](https://vercel.com/docs/environment-variables/managing-environment-variables)

| `AI_PROVIDER` | Autentisering | Valgfri modellinnstilling |
| --- | --- | --- |
| `vercel` (standard) | Vercel OIDC når det er aktivert for prosjektet. En konfigurert `AI_GATEWAY_API_KEY` har forrang. | `AI_GATEWAY_PROFILE_MODEL` |
| `openrouter` | `OPENROUTER_API_KEY` | `OPENROUTER_PROFILE_MODEL`, med `OPENROUTER_COMMENTARY_MODEL` for nissekommentarer |

Vercel AI Gateway bruker `anthropic/claude-sonnet-5.5` som standard. OpenRouter bruker `openai/gpt-4.1-mini` som standard. For å bruke Sonnet 5.5 via OpenRouter til oppfølgingsspørsmål, sett `AI_FOLLOWUP_PROVIDER=openrouter` og `OPENROUTER_PROFILE_MODEL=anthropic/claude-sonnet-5.5`. Modellen for oppfølgingsspørsmål må støtte strukturert JSON.

Nissekommentarer har to uavhengige miljøvariabler. Lokalt settes de i `.env.local`. På Vercel settes de per miljø før neste deploy.

- `SANTA_TTS_ENABLED=1` aktiverer opplesing. `0` eller en manglende verdi slår den av.
- `VITE_SANTA_TEXT_ENABLED=0` skjuler kommentarteksten. Med `1` eller uten variabelen vises teksten.

Opplesing bruker `OPENROUTER_API_KEY` og `ELEVENLABS_VOICE_ID` på serveren uansett verdi for `AI_PROVIDER`. Bruk en nøkkel fra OpenRouter-arbeidsområdet der ElevenLabs-nøkkelen med tilgang til stemmen er koblet til. Eleven v4 får den ferdige kommentaren, og lydklippet lagres i smakingens private cache. Hvis nettleseren stopper automatisk avspilling, kan arrangøren trykke på nissen.

I lokal utvikling lagres profilene i nettleseren, med isolasjon mellom testbrukere. Med `AI_GATEWAY_API_KEY` i `.env.local` lager Vercel AI Gateway oppfølgingsspørsmål når du starter `npm run dev` og åpner appen på `localhost`. Hvis kontoen ikke har tilgang til standardmodellen, sett `AI_GATEWAY_PROFILE_MODEL` til en tilgjengelig modell med støtte for strukturert JSON. Start utviklingsserveren på nytt etter endringer i `.env.local`. Spørsmålene lagres i nettleseren, og grensefeltet sendes aldri med. Uten AI-legitimasjon brukes eksempelspørsmål. Nissekommentarer bruker eksempeltekster med mindre du aktiverer dem som beskrevet nedenfor. RLS verifiseres separat mot ekte PostgreSQL.

### Prøv modellgenererte nissekommentarer i appen

1. Sett `AI_GATEWAY_API_KEY` i `.env.local` for standardleverandøren, eller sett `AI_PROVIDER=openrouter` og `OPENROUTER_API_KEY`. Sett `SANTA_TTS_ENABLED=1`, `OPENROUTER_API_KEY` og `ELEVENLABS_VOICE_ID` for å teste opplesing.
2. Start appen med `VITE_LOCAL_LIVE_ROASTS=1 npm run dev` og åpne adressen på `localhost`.
3. Logg inn som Anna og lagre fiktive svar under «Min nisseprofil». Åpne testsmakingen med eksempelvurderinger og velg «Nissen» i resultatlisten. I testsmakingen har alle fire allerede vurdert Testjuleøl 10. Du kan også legge inn egne vurderinger med testbrukerne eller klikke på en utmerkelse i resultatlisten.
4. Oppdater resultatlisten og velg «Nissen» igjen for en ny kommentar etter at du har endret en vurdering, en profil eller prompten.

Med denne innstillingen sendes lokale vurderinger og relevante testprofiler til den valgte AI-leverandøren via Vite. Lokale kommentarer bruker ingen database eller kommentarcache.

`npm test` kjører API-tester med simulerte eksterne tjenester og isolerte PostgreSQL-tester av migrasjonen. PostgreSQL starter midlertidig på port 55449 og slettes etterpå. For `npm run test:browser` starter du serveren med `VITE_LOCAL_LIVE_ROASTS=0 VITE_SANTA_TEXT_ENABLED=1 npm run dev -- --host 127.0.0.1 --port 5178 --strictPort`. Installer nettleseren med `npx playwright install chromium` hvis den mangler. Kjør server og Playwright med utvidede rettigheter ved agentverifisering. Se [verifikasjonsrapporten](docs/nisseprofil-verifikasjon.md).

## Tilgang til smakinger

Tilgangsmigrasjonen i `supabase/migrations/20261205000100_tasting_access.sql` knytter arrangørrollen til bruker-ID-en for den bekreftede kontoen morten.tangen@gmail.com og flytter eksisterende koder til en privat tabell. Arrangøren finner koden inne på smakingen. Deltakere logger inn og bruker koden for å bli med. Avslutt smaking låser vurderingene og stenger for nye deltakere. Arrangøren kan fortsatt spille av kommentarer. Gjester som har blitt med i en åpen smaking, kan få opptil to AI-genererte oppfølgingsspørsmål per profil. Bare arrangøren kan generere nissekommentarer.


## Produksjonssetting

Push til `master` starter produksjonsdeploy via Vercels Git-integrasjon. Vercel bygger appen først og kjører deretter ventende Supabase-migrasjoner. En migreringsfeil stopper bygget. Preview-deploys hopper over databasesteget.

1. Sjekk at Vercel-prosjektet bruker `master` som produksjonsgren og eksponerer systemvariablene, inkludert `VERCEL_ENV`.
2. Under **Settings → Environment Variables** i Vercel legger du til `SUPABASE_DB_URL` som en sensitiv variabel kun for **Production**. Bruk tilkoblingsstrengen fra **Connect → Session pooler** i Supabase-prosjektet som produksjonsappen bruker. Sett inn databasepassordet og prosentkod spesialtegn i passordet.

Før første produksjonsdeploy må databasen ha den eksisterende grunnstrukturen fra rotens SQL-filer og en bekreftet konto for arrangøren. Supabase registrerer migrasjonene fra `supabase/migrations/` som er kjørt, slik at senere deploys bare kjører nye filer.

Hvis publisering feiler etter at databasen er oppdatert, kjør releasen på nytt. Ved første overgang kan enkelte handlinger i den gamle appen være utilgjengelige i tidsrommet mellom disse stegene.
