# Patchnoter — GSB Bødekasse

Udviklerfokuseret ændringslog. Opdater denne fil og bump versionen i `package.json` som del af ethvert ship.

---

## v1.9.2 — 10. december 2026

- Medlemmer kan igen starte og registrere en MobilePay-betaling efter rettelsen af betalingsservicen.

---

## v1.9.1 — 10. december 2026

- Medlemmer, der har meldt en MobilePay-betaling som gennemført, får ikke nye renter på de dækkede bøder, mens en administrator behandler betalingen.

---

## v1.9.0 — 8. december 2026

- Medlemmer og administratorer kan se holdets bøder, bøderegler, betalingsstatus og rentegebyrer i Historik på tværs af sæsoner.
- Filtrér Historik efter aktivitet eller medlem, og hent ældre aktiviteter.
- Se, om en MobilePay-betaling er registreret, godkendt eller afvist, og hvem der har fået et rentegebyr.
- Historik viser ændringer i bødebeløb og medlemsroller, tilbagetrukne forslag og om turneringskredit blev brugt med det samme eller gemt til senere.
- Medlemmer får en privat besked, når en administrator godkender eller afviser deres betaling.

---

## v1.8.1 — 8. december 2026

- Holdoversigten bruger færre opslag og viser senest hentede data, når du går tilbage fra en medlemsprofil.
- Medlemsprofilen viser saldoen, mens bøder og renter hentes. Betalingsoversigten opdateres, når en administrator behandler en betaling.
- Administratorer kan slette ældre rentegebyrer, også når rentemåneden mangler.

---

## v1.8.0 — 2. december 2026

**Feature: Verificerede rentegebyrer (F033)**

- Administratorer godkender månedlige rentekørsler manuelt før opkrævning starter
- Admin kan fritage enkeltpersoner (fx hvis de har betalt direkte i MobilePay)
- Renter opkræves derefter automatisk dagligt (5 DKK/dag) dokstul en kørsel er godkendt
- Cloud Scheduler håndterer daglig opkrævning — admin kører ingen scripts
- Alle rentegebyrer har korrekt månedsbetegnelse og triggering fine-IDs for audit trail

---

## v1.7.4 — 4. november 2026

**Bugfix: Opdateringsknap i Hold vises nu kun for admins**

- Opdateringsknappen i "Hold"-fanen (🔄) vises nu kun for admins
- Medlemmer ser ikke længere admin-værktøjet i holdoversigten

---

## v1.7.3 — 4. november 2026

**Bugfix: Hold-oversigt viser nu saldo korrekt efter bødetildeling og turneringskredit**

- Medlemmers saldo i "Hold" opdateres nu stabilt efter nye bøder, også når samme medlem tildeles flere bøder i samme handling
- Turneringskredit og bødetildeling bliver nu beregnet konsekvent i samme flow, så saldoen forbliver korrekt
- Hold-oversigten bruger nu en entydig balancesource pr. medlem i sæsonen, så visningen ikke hopper mellem gamle og nye saldoer

---

## v1.7.2 — 8. oktober 2026

**Feature: Rentegebyr-visning forbedringer**

- Når et medlem har flere rentegebyr, vises de nu i en udvidelig accordion for bedre overblik
- Antal rentegebyr vises nu som et lille badge ved siden af "Renter"-overskriften i medlemsprofil
- Hvert rentegebyr viser nu betalingsstatus: Ubetalt, Afventer, Godkendt, eller Afvist
- Medlemmer får nu en advarsel i deres egen profil når de har ubetalte rentegebyr: "Du har ubetalte bøder fra sidste måned! Dine renter er nu [beløb]"
- Administratorer kan se medlemmernes rentegebyr når de klikker på dem, men ser ikke deres personlige advarsler

---

## v1.7.1 — 8. oktober 2026

**Bugfix: Hold-oversigt UX forbedringer**

- Podium-medaljer for top 3 spillere vises nu med medalje-farver: guld 🥇, sølv 🥈 og bronze 🥉
- Fjernet unødvendige hover-effekter på podium-kort og medlemmers liste for stilnere visuelt design
- Fixet bug hvor Hold-oversigten genopfriskede når man åbnede browserens udviklerværktøjer

---

## v1.7.0 — 7. oktober 2026

**Feature: Administratorer kan genvinde forældede ventende betalinger (F030)**

- Administratorer ser nu betalinger, der har ventet over 24 timer, i deres eget afsnit under "Godkend betalinger"
- Forældede betalinger vises med en advarsel (⏰ Forældet) så administratorer hurtigt kan se hvilke betalinger der mangler opmærksomhed
- Administratorer kan godkende eller afvise forældede betalinger direkte — når medlemmer forlader MobilePay uden at vende tilbage til appen
- Hver foræld betaling viser hvor længe den har ventet, navn på medlem, beløb og hvilken bøde der er tale om
- Dine saldo-oversigter opdateres automatisk når en forældet betaling bliver løst

---

## v1.6.1 — 7. oktober 2026

**Bugfix: Rentegebyr vises nu korrekt i Hold-oversigt**

- Rentegebyr tælles nu med i det samlede skyldige beløb, der vises for hvert medlem i "Hold"-tabellen
- Holdoversigten viser nu matematisk korrekt sum: Samlet udstedt = Skyldigt + Betalt ✓

---

## v1.6.0 — 1. oktober 2026

**Feature: Brugervenlig rentegebyr-integrazione**

- Medlemmer kan nu se deres opkrævede rentegebyr i deres egen profil og betale dem sammen med bøder
- Når du betaler rentegebyr sammen med bøder, behandles de som en samlet betaling med MobilePay
- Administratorer kan se rentegebyrerne når de klikker på medlemmer i Hold-oversigten — hver medlemsprofil viser nu både bøder og renter
- Holdoversigten viser nu korrekte samlet beløb: "Udestående" og "Godkendt" inkluderer nu både ubetalt gæld og rentegebyr
- Rentegebyrerne for hver medlems profil sorteres efter dato (nyeste først) for at være nemme at gennemgå

---

## v1.5.0 — 1. oktober 2026

**Feature: Daglige rentegebyr på ubetalt gæld (F029)**

- Medlemmer med ubetalt gæld fra forrige måned begynder nu at få opkrævet 5 kr. i rentegebyr dagligt
- Rentegebyrerne vises sammen med bøderne i medlemmets "Mine bøder" sektion — medlemmerne kan nu betale både bøder og renter i en betaling
- Administratorer har nu et nyt "Rentegebyr" område i admin-panelet, hvor de kan se hvor meget hver medlem skylder i rente og hvilke måneder der er påkrævet betaling
- Administratorer kan klikke på et medlem for at se alle opkrævede rentegebyr med datoer
- Rentegebyrerne stopper når et medlem initierer betaling (status "afventer godkendelse") eller betalingen godkendes
- Hvis en betaling bliver bestridet, genstartes rentegebyrerne fra næste dag

---

## v1.4.0 — 30. september 2026

**Feature: Forbedret arbejdsgang ved tildeling af bøder**

- Administratorer bliver nu på "Giv bøde" fanen efter tildeling i stedet for at blive sendt til "Hold" fanen — bedre workflow når man skal give flere bøder
- Nye søgefunktioner: søg efter bødetyper både i "Bøder" kataloget og i "Historik" fanen
- Administratorer kan nu gentage en bøde 2-10 gange ved tildeling — praktisk når en spiller har begået samme fejl flere gange på måneden (f.eks. 5 gange "glemt dusch")

---

## v1.3.2 — 30. september 2026

**Forbedring: Mere pålidelige medlemsdata og saldo-overblik**

- Medlemsdata hentes nu mere konsistent, så holdtilknytning altid følger det rigtige hold
- Forbedret datakvalitet i baggrunden, så gamle medlemsfelter ikke længere skaber støj i systemet
- Rettet beregning i medlemsoversigter, så valg om at medtage slettede bøder nu respekteres korrekt
- Forbedret intern logning ved login, så fejlsøgning af medlemsadgang er mere præcis

---

## v1.3.1 — 23. september 2026

**Feature: Søgbar bødetype-valg ved tildeling (F028)**

- Administratorer kan nu søge efter bødetyper når de skal tildele bøder til medlemmer
- Hurtig søgning i øjeblikkelig tid — filtrerer efter titel, beskrivelse eller beløb
---

## v1.3.0 — 23. september 2026

**Feature: Administratorer kan slette bøder fra medlemsprofil (F027)**

- Administratorer kan nu slette bøder direkte fra medlemmets profilside via "Slet bøde" knap
- Bekræftelsesdialog med advarsel om at handlingen ikke kan fortrydes
- Bøden soft-deletes (gemmes i databasen med `deletedAt` timestamp for revision)
- Betalingsjournal bevares for revision selvom bøde slettes
- Medlemmets saldo opdateres automatisk efter sletning

---

## v1.2.1 — 15. september 2026

**Forbedring: Medlemsantal i Hold-tab**

- Medlemmer kan nu se det totale antal medlemmer på holdet via et nyt label øverst på medlemslisten
- Medlemmertallet opdateres automatisk når nye medlemmer tilføjes eller fjernes

---

## v1.2.0 — 15. september 2026

**Feature: Forbedringer til medlemsbødefinansieringsforslag (F026)**

- Medlemmer kan nu redigere deres afventende forslag direkte fra detaljesiden
- Forbedret visuel feedback med konsistente badge-stilarter for status (Afventer/Godkendt/Afvist)
- Dynamiske knaptitler i form ("Opret forslag" vs "Gem ændringer") afhængigt af om det er nyt eller redigering
- Bedre validering og feedback under gem-processen
- Testdokumentation tilføjet for proposal-funktionaliteten

---

## v1.1.0 — 3. september 2026

**Feature: Medlems bødefinansieringsforslag (F026)**

- Medlemmer kan nu foreslå nye bødetype til holdet via "Ny forslag" knap
- Forslag udfyldes med titel, beløb (DKK), emoji og optional beskrivelse
- Medlemmer kan se deres egne forslag under "Mine forslag" med status (Afventer/Godkendt/Afvist)
- Medlemmer kan redigere afventende forslag eller trække dem tilbage når som helst
- Administrators får nyt "Nye forslag {X}" knap med live badge der viser antal afventende forslag
- Administrators kan gennemgå, godkende eller afvise medlemsforslag
- Godkendte forslag bliver automatisk oprettet som nye bødetype i katalogen
- Alle forslag-handlinger logges i aktivitetsloggen for fuld revision trail

---

## v1.0.1 — 2. september 2026

**Feature: Patchnoter-visning**

- Tilføjet fuldt integreret patchnoter-feature med paginering og GitHub-issue-linkering
- Brugere kan se hele ændringshistorikken via nyt "Patchnoter 📝" menu-item i sidenavigation
- Versionsnummeret i navbaren er nu klikkabelt og navigerer til patchnoter-siden
- Logout knap flyttet til bunden af side menu

---

## v1.0.0 — 1. september 2026

**Release: Første offentlige version til hele klubben**

- Stabil, produktionsklar version med alle kernefunktioner
- Klar til brug af alle medlemmer i GSB Bødekasse

---

## v0.25.0 — 27. august 2026

**Feature: PWA installation prompt (F025)**

- Tilføjet installation prompt til velkomstskærmen som opmuntrer nye besøgende til at installere appen
- Android-brugere får en native installationsknap via browser-API'et
- iOS-brugere får step-by-step instruktioner i en accordion (dansk vejledning)
- Prompt kan afvises og vises ikke igen (gemmes i localStorage)
- Installer-mulighed tilgængelig fra profilsiden for alle mobile brugere
- Detektion af om appen allerede kører som installeret PWA — ingen prompt vises
- Desktop-browsere ignoreres (appen er mobile-first)
- Fuld platform-detektion og tilpasning til Android vs iOS brugerflade

---

## v0.24.2 — 27. august 2026

**Test: Omfattende testdækning for F024 balance tracking**

- Tilføjet 36 tests fordelt på 3 testfiler til fuld dækning af balance tracking funktionalitet
- `balances.test.ts` (15 tests): Enhedstests for kernefunktioner til balance opdatering og håndtering
- `payments-balance.test.ts` (11 tests): Integrationstests for alle betalingsoperationer (godkend, afvis, refundér, afstem)
- `fines-balance.test.ts` (10 tests): Integrationstests for bøde-operationer (slet, gendan) med balance opdateringer
- Dækker alle balance-tilstandsovergange (outstanding ↔ pending ↔ approved)
- Tester delte bøder med flere brugere og forskellige betalingsstatusser
- Verificerer korrekt opdatering af season totaler (totalOutstanding, totalPendingBalance, totalApprovedBalance)
- Alle tests bestået — beskytter mod regression af kritiske balance tracking bugs

---

## v0.24.1 — 15. august 2026

**Fix: Hvid skærm ved retur fra MobilePay (kritisk)**

- Rettet kritisk fejl: `window.open("_blank")` åbnede en ny tab i iOS Safari, som stod blank efter MobilePay-betaling — brugeren var fanget i tom fane uden historik at gå tilbage til
- Ændret til `window.location.href` så appen navigerer i den aktuelle fane; sessionStorage-kladden sikrer at betalingen registreres ved retur
- Tilføjet prominent toast-besked øverst på skærmen ved vellykket betaling (forsvinder automatisk efter 6 sekunder, kan lukkes manuelt)
- Toast vises med ✅ ikon og klar besked: "Betaling modtaget! En admin godkender hurtigst muligt."

---

## v0.24.0 — 13. august 2026

**Feature: Fleksibel betaling af valgte bøder i profil**

- Profilbetaling understøtter nu valg af én, flere eller alle udestående bøder før MobilePay åbnes
- Tilføjet checkbox-liste over ubetalte bøder med beløb, så medlemmet kan betale delvist ved behov
- Tilføjet separat handling for **Betal valgte** og **Betal alle** i samme flow
- MobilePay-returflowet bevares robust med registrering som `pending` efter app-retur
- Udvidet tests for både delvis betaling og betaling af alle bøder i profil

---

## v0.23.1 — 13. august 2026

**Fix: Stabilisering af MobilePay-retur i profilbetaling**

- Rettet profilens betalingsflow, så appen ikke crasher ved retur fra MobilePay
- Når bruger vender tilbage efter betaling, oprettes betaling nu som `pending` og vises til admin-godkendelse
- Tilføjet brugerbesked: "Din betaling er modtaget. En admin vil godkende hurtigst muligt."
- Tilføjet tydelig markering i profil: "Midlertidigt betalt ... (afventer godkendelse)"
- Forbedret beregning i profiloversigt, så samme bøde ikke dobbelttælles under blandede betalingsstatusser
- Tilføjet målrettede tests for profilens returflow og pending-markering

---

## v0.23.0 — 11. august 2026

**Feature: MobilePay Box Integration (F023)**

**F023 - Betal Bøde (MobilePay Box):**
- Erstattet MobilePay deep-link flow med MobilePay Box URL-flow
- Admin kan nu konfigurere MobilePay Box URL i Indstillinger → Konfiguration-tab
- Nyt to-trins betalingsflow på "Mine Bøder":
  - Pre-payment dialog: Viser bødetitler, total, og "Åbn MobilePay"-knap
  - Åbner MobilePay Box URL i nyt tab (`window.open`)
  - Post-payment dialog: "Har du gennemført betalingen?" med Ja/Nej-knapper
  - "Ja" opretter betaling med status "pending" til admin-godkendelse
- Ny "Betal alle"-knap i "Mine Bøder" når flere ubetalte bøder eksisterer
- Opdateret Admin Godkend Betalinger til at vise "3 bøder samlet" for kombinerede betalinger
- Bagudkompatibelt schema: både `fineId` (legacy) og `fineIds` (v2) understøttes
- Firestore rules opdateret: team-admins kan nu opdatere teams, medlemmer kan oprette pending payments
- Fjernet `mobilePayRecipient` felt fra Team-typen (erstattet med `mobilePayBoxUrl`)
- Ny `createCombinedPayment()` funktion til at håndtere kombinerede betalinger
- ActivityLog metadata opdateret til at bruge `fineIds` array i stedet for enkelt `fineId`

---

## v0.22.0 — 10. august 2026

**Features: Admin Management Tools (F022, F015)**

**F022 - Medlemshåndtering:**
- Tilføjet Medlemmer-tab i Indstillinger med fuld adminrolle-kontrol
- Admin kan se alle aktive medlemmer med rolle-badges (Admin/Medlem)
- Promover medlem til admin eller degrader admin til medlem
- Fjern medlem med inline bekræftelse — kaskaderer soft-delete af alle medlemmets bøder
- Sikkerhedsbarrierer: Blokerer selvfjernelse og demotion af sidste admin
- ActivityLog-integrering: `member.roleChanged` og `member.removed` entries

**F015 - Betalingsrefundering & Manuel afstemning:**
- Tilføjet Refunder-tab i Indstillinger for admin-bruger med to sektioner
- Refunder-sektion: Viser senest godkendte betalinger som kan refunderes (status → unpaid, clear approvedAt/approvedBy)
- Manuel betaling-sektion: Viser ubetalte og bestridte betalinger til manuel godkendelse (kontantbetaling)
- Inline bekræftelses-dialoge for både refunderings- og godkendelsesflow
- ActivityLog-integrering med `payment.refunded` og `payment.reconciled` action-strings inkl. metadata
- Knapper deaktiveres under behandling, tom tilstand når ingen elementer
- Korrekt sortering: godkendte betalinger efter dato (nyeste først), ubetalte efter medlemsnavn (A-Z dansk)

---

## v0.21.0 — 24. juli 2026

**Feature: Podium Badges & UI Polish (F018)**

- Tilføjet podium-badges for top 3 spillere sorteret efter udestående gæld
- Medaljer (🥇🥈🥉) viser de tre største syndere på holdoversigten
- Visuelt distinkte borders: 1. plads (blå), 2. plads (guld), 3. plads (standard)
- Cirkulære avatarer med initialer i podium-visning
- Ny fejrings-card når alle bøder er betalt — med animation og gradient-baggrund
- Tilføjet "Afventer" og "Anket" badges ved spillernavne for betalingsstatus
- Forbedrede hover-effekter på medlem-rækker: translateX + box-shadow
- Smooth animations: podium pulse, celebration bounce, hover transitions
- Alle forbedringer fungerer i både lys og mørk tilstand
- Fejlrettelse: Fjernet duplikeret `display` property i podium-avatar CSS

---

## v0.20.0 — 5. juni 2026

**Feature: Brand Visual Identity (F020)**

- Implementeret Greve Badminton's officielle brandfarver gennem hele app'en
- Primær Blå (#005AA9) er nu dominerende i navigation, knapper og interaktive elementer
- Sekundær Blå (#0077CC) bruges til hover-tilstande
- Accent Guld (#F2B705) fremhæver aktive tilstande og badges
- Top- og bundnavigation bruger nu blå baggrund med hvid tekst for stærk brandidentitet
- Forbedret knap-styling med federe skrifttype (700) og lift-on-hover effekt
- Dark mode (violet theme) bevaret med opdaterede navigationfarver
- Alle farver opfylder WCAG AA kontrastkrav for tilgængelighed
- Rettet TypeScript-fejl i TeamOverview vedrørende payment status-flag

---

## v0.19.0 — 2. juni 2026

**Feature: Test flow af betaling af bøder (sandbox-flow uden MobilePay)**

- Betaling-knappen i Profil-visningen er nu aktiv uden MobilePay-modtager. Betaling markeres som afventer admin-godkendelse, og en informationsbesked vises i stedet for at blokere knappen
- Holdoversigt og Historik-visning genindlæser nu automatisk data ved app-fokus og ved synlighedsskift (tab-return), så saldi altid er opdaterede efter bødetildeling eller godkendelse
- Ny test-suite for det fulde betalingsflow i `payments.test.ts` (8 tests): initiatePayment, approvePayment, disputePayment samt E2E-simuleringer af komplet flow
- Ny test-suite for `assignFineWithPayment` i `fines.test.ts` (5 nye tests): enkelt- og bulk-tildeling, fejlscenarier og korrekt skriv til ActivityLog
- Ny test-suite for Profil-visningens betalingsflow i `PersonalOverview.test.tsx` (9 tests): rendering, betal-knap, status-ændringer og visnings-tilstande
- Samlet test-dækning øget fra 11 til 33 tests

---

## v0.18.0 — 3. juni 2026

**Feature: Forbedret Profil-visning og UI-strømlining**

- Omdøbt "Mine" til "Profil" i bundmenuen og samlet kontoindstillinger i én visning
- Tilføjet tre opsummeringskort i Profil med nøgletal: Bøder i alt, Skylder og Betalt
- Fjernet duplikeret "Konto"-menupunkt fra sidemenuen — al profilfunktionalitet er nu samlet ét sted
- Top-navigationsbar er nu sticky med fast placering, så den bliver synlig under scroll
- Strømlinet overskriftstørrelse til 1.2rem på tværs af alle faner for ensartet hierarki
- Justeret skriftstørrelser i stat-kort for bedre visuel balance og læsbarhed

---

## v0.17.0 — 2. juni 2026

**Feature: Bulk-operationer og forbedret versionsdetektion**

- Bulk-operationer til bødetildeling med fremskridtsvisning for lang-kørende operationer
- Ny `bulkSoftDeleteFines` og `bulkRestoreFines` funktionalitet med batch-support (450 ops/batch)
- Forbedret fortryd-funktion understøtter nu både enkelt- og bulk-tildeling af bøder
- Tilføjet genbrugelig `BulkOperationProgress`-komponent med tilgængelighedsattributter
- Alle bulk-operationer logger til ActivityLog i overensstemmelse med domænereglerne
- Omfattende test-suite tilføjet (7 tests for bulk-operationer)
- **Fejlrettelse:** Versionsdetektion bruger nu localStorage til at eliminere falsk "ny version tilgængelig" besked ved hver opdatering — beskeden vises kun ved faktisk versionsskift

---

## v0.16.0 — 2026-05-29

**Feature: Admin-godkendelse af betalinger + release-klargøring af Hold-flow**

- Ny admin-visning til godkendelse af betalinger med handlingerne **Godkend** og **Underkend**
- Firestore betalingsflow udvidet med query for ventende betalinger samt opdateringer til godkendelsesflowet
- Adgangsstyring rettet, så brugere med godkendelsesrettighed kan se indstillingsvejen til admin-godkendelse
- Tilføjet test-setup med Vitest + Testing Library og nye tests for admin-godkendelsesflowet
- Tilføjet tilgængelighedsforbedringer i admin-godkendelsesvisningen (status/alert-roller og semantisk liste)
- Fjernet midlertidige demo-kodeveje fra appens production-flow

---

## v0.15.0 — 2026-05-29

**Feature: Nyt layout og indhold på Hold-visning**

- Hold-siden har fået et nyt layout inspireret af Profil-visningen
- Nyt header-card øverst viser "Bødekasse Saldo" med det samlede indbetalte beløb for sæsonen
- Tre detaljekort viser henholdsvis Udstedt bøder, Skyldigt og Indbetalt for holdet
- Fuldstændig medlemsliste erstatter den tidligere rangordning; hvert element viser profilbillede-pladsholder, navn og rolle (Medlem, Admin, Super Admin)
- Saldo-kolonnen differentierer tydeligt: orange for udestående beløb, grøn for betalt og dæmpet grå for nul
- Alle beløb beregnes fra Firestore (betalinger og bøder for den aktive sæson)
- Fjernet aktivitetsfeed fra Hold-visningen i overensstemmelse med de nye designkrav

---

## v0.14.0 — 2026-05-29

**Feature: Holdoversigt med gældsrækkefølge og visning af andres bøder**

- Holdoversigten viser nu alle spillere sorteret efter udestående gæld (højest øverst)
- Hvert række viser total gæld, antal bøder samt indikatorer for afventende (⏳) og omtvistede (⚠️) betalinger
- Fejrer med konfetti-tilstand når alle skylder 0 kr., og viser en fejlbesked når der ingen aktiv sæson er
- De seneste 10 aktivitetshændelser vises som et feed under rangordningen
- Tryk på en spiller åbner deres bødeoversigt i læsetilstand (ingen betalingsknapper)
- Aktivitetslog-tekster inkluderer nu modtagernavn ved bødetildeling og betalers navn ved godkendelse/omtvistelse
- Rettelse: omtvistede betalinger tælles nu korrekt med i det udestående beløb
- Rettelse: Firestore-regler tillader nu et medlem at overføre sin egen betaling fra `unpaid` → `pending` (MobilePay-initiering)

---

## v0.13.1 — 2026-05-28

**Fix: robust læsning af Firestore-datoer**

- Appen crasher ikke længere når ældre eller manuelt oprettede Firestore-dokumenter indeholder ISO-datoer i stedet for Firestore Timestamps
- Konverterlaget accepterer nu både `Timestamp`, `Date` og strengværdier ved læsning af dato-felter
- Fjerner fejlen `ts.toDate is not a function` ved indlæsning af brugere og relaterede flows

---

## v0.13.0 — 2026-05-28

**Feature: Massebøder og rigtig historikvisning**

- Fanen "Giv bøde" understøtter nu tildeling til én eller flere spillere i samme handling
- Bødetildeling kræver igen en aktiv sæson, så nye bøder altid knyttes korrekt til sæsonen
- Flowet advarer nu ved mulig dobbelt bøde samme dag for samme spiller og bødetype, med mulighed for eksplicit at fortsætte
- Historik-fanen henter nu rigtige aktivitetsdata fra Firestore med filtre, pagination og læsbar dansk hændelsestekst
- Betalingslinjer oprettet under bødetildeling bliver nu også logget eksplicit i aktivitetshistorikken

---

## v0.12.5 — 2026-05-28

**Dev: Sæsonkrav fjernet midlertidigt fra bødetildeling**

- Bøder kan nu tildeles uden en aktiv sæson — blokerende sæsoncheck er kommenteret ud med `TODO(season)`
- Gælder kun under udvikling; logikken genindsættes når sæsonstyring er klar

---

## v0.12.4 — 2026-05-27

**UI: Opstartsvisning opdateret med ny tekst og loading spinner**

- Beskeden ved app-opstart (status `checking`) er ændret fra "Henter konto..." til "Ny version opdateres. Der går lige et par sekunder…"
- Opstartsvisningen viser nu en tydelig spinner, så brugeren kan se at appen stadig indlæser

---

## v0.12.3 — 2026-05-25

**Fix: Evangeliet er nu en separat fane — ikke en erstatning af Bøder (F011)**

- Evangeliet er nu sin egen feature under `src/features/evangeliet/`
- Bundnavigationen har nu 5 faner: Hold, Mine, Bøder, Evangeliet, Historik + Profil
- Fanen "Bøder" er genoprettet med fuld CRUD-funktionalitet som før
- Evangeliet er en separat, skriftrulle-inspireret læsevisning af bødetyperne — uden redigerings­muligheder
- Det eksisterende fine-rules-system er uberørt

---

## v0.12.2 — 2026-05-24

**Feature: Evangeliet (F010)**

- Fanen "Bøder" er omdøbt til "Evangeliet" i bundnavigationen og sidemenuen
- Evangeliet-siden har fået en skriftrulle-inspireret læsevisning med fulde forklaringer for hver bøde
- Admins og super-admins kan fortsat oprette, redigere og slette opslag direkte fra Evangeliet
- Formulartekster er opdateret, så redigering af bøderegler passer til Evangeliet-oplevelsen

---

## v0.12.1 — 2026-05-24

**Fix: Profil-flow robusthed og performance (F012)**

- Profilsiden henter nu kun bøder tildelt den aktive bruger via dedikeret Firestore-query i stedet for hele holdets bødeliste
- Ved fejl i betalingsoversigt nulstilles visningen til 0 kr. og der vises nu en "Prøv igen"-knap til genindlæsning
- "Betal nu" er nu eksplicit deaktiveret når holdets MobilePay-modtager mangler, med forklarende fejltekst til brugeren
- MobilePay fallback er gjort mere robust: web-fallback åbnes kun hvis appen ikke åbner, og sker i samme fane
- Profil-opdatering er gjort robust mod manglende bruger-dokument ved merge-write i Firestore

---

## v0.12.0 — 2026-05-24

**Feature: Brugerprofil (F012)**

- Nyt menupunkt "Profil" (🪪) er tilføjet i venstre sidemenu for alle indloggede brugere
- Profilsiden viser en personlig oversigt med avatar-initialer, brugernavn og e-mail
- E-mail-feltet er skrivebeskyttet (disabled) og kan ikke ændres
- Brugernavn er et redigerbart tekstfelt; ændringer gemmes direkte til Firestore ved tryk på "Gem"
- Finansiel oversigt med to kort: "Indbetalt i alt" (godkendte betalinger) og "Udestående" (ubetalte/afventende betalinger)
- "Betal nu"-knap åbner MobilePay deep link med samlet udestående beløb; deaktiveret ved 0 kr. udestående
- Siden følger appens grøn/violet farvetema og er fuldt responsiv på 430px

---

## v0.11.4 — 2026-05-24

**UI: Historik-layout med faner**

- Fanen "Aktivitet" er omdøbt til "Historik" i navigationen
- Historik-siden har nu tre filtre under top-navbaren: "Alle", "Bøder" og "Betalinger"
- Aktivt filter markeres med tema-farvet underline/outline for tydelig visuel status
- Tom-tilstandstekst skifter nu efter valgt historikfilter

---

## v0.11.3 — 2026-05-24

**Fix: superAdmin adgang til bøder + automatisk holdtilknytning til GSB**

- Rettighedstjek for bøder er justeret, så både `admin` og `isSuperAdmin` kan oprette, redigere og slette bøder
- SuperAdmin uden eksplicit teamrolle får nu stadig adgang via null-sikre permissions i bødeflowet
- Ved login oprettes medlemskab automatisk på holdet `GSB` for brugere uden aktivt medlemskab (single-team model)
- Eksisterende brugere er backfill'et til `GSB`, så bøde-fanen ikke længere rammer tilstanden "Intet hold valgt"
- Agent-instruktioner er opdateret med obligatorisk `git pull origin main` før implementering og Playwright screenshot-evidens ved visuelle ændringer

---

## v0.11.2 — 2026-05-23

**Fix: CRUD-flow for bøder matcher admin/superAdmin behov**

- Admins og superAdmins kan nu redigere bøder via redigeringsikonet i fanen "Bøder"
- Redigeringsvisningen har nu en tydelig rød skraldespandsknap til at slette (deaktivere) en bøde
- Formularen bruger nu feltnavnet "Navn" for bøden, mens "Beløb" fortsat er et påkrævet numerisk felt
- F010-spec er opdateret, så flowet beskriver sletning fra redigeringsvisningen og adgang for superAdmins

---

## v0.11.1 — 2026-05-23

**Fix: Cloud Functions deploy bygger ikke dobbelt lokalt**

- `deploy:functions:safe` genbruger nu det eksisterende deploy-flow i stedet for at bygge functions lokalt to gange
- Bevarer Firebase `predeploy`-builden som eneste lokale build-trin før upload
- Reducerer unødvendig lokal ventetid ved deploy af Cloud Functions

---

## v0.11.0 — 2026-05-23

**Refaktor: forenklet rollemodel + dokumentation i sync**

- Kanonisk team-rollemodel er forenklet til `member` og `admin`
- `isSuperAdmin` fastholdes som separat bruger-flag til scoped globale funktioner (idéforslag)
- Domænetyper, specs og agent-instruktioner er opdateret, så rollebeskrivelser er konsistente på tværs af repoet
- Tilføjet migrerings-callable i Cloud Functions til normalisering af legacy medlemsroller (`player/captain/treasurer` -> `member`)
- Firestore-regler er midlertidigt beholdt i den eksisterende, mindre stramme model indtil næste sikkerhedsiteration

---

## v0.10.2 — 2026-05-23

**UX Fix: Idéforslag starter på filteret "Ny"**

- I forslagsoverblikket er standardfilteret ændret fra `Alle` til `Ny`
- Gør det lettere at se nyligt oprettede idéer med det samme ved åbning af fanen

---

## v0.10.1 — 2026-05-23

**Feature: Mine som startfane + GitHub Project automation + deploy scripts**

- Appen starter nu i fanen "Mine" ved login, så brugeren lander direkte på personlig visning
- Ved eksport af idéforslag til GitHub tilføjes issue automatisk til GitHub Project `AndreasHoff/projects/5`
- Nyoprettede issue-items sættes automatisk til status `Todo` i project-feltet `Status`
- Tilføjet root scripts til Cloud Functions-workflow:
	- `build:functions`
	- `deploy:functions`
	- `deploy:functions:safe` (byg først, deploy derefter)

---

## v0.10.0 — 2026-05-23

**Feature: Hold-fane viser alle medlemmer + opdateret bundnavigation**

- Hold-fanen henter nu alle brugere fra Firebase (`users`) og viser dem som medlemmer i en sorteret liste
- Tilføjet loading-, fejl- og tom tilstand i Hold-visningen for mere robust datahåndtering
- Firestore data layer udvidet med `getUsers()` og eksporteret via `src/lib/firestore/index.ts`
- Bundnavigationen er udtrukket til en separat komponent: `BottomNavbar`
- CSS-navngivning opdateret fra `app-nav` til `bottom-navbar` for tydeligere struktur
- Bundnavigationen er gjort fuld bredde uden kantlinje og uden border radius

---

## v0.9.2 — 2026-05-22

**UI Fix: Tydelig låst tilstand på forslagshandlinger**

- Forbedret disabled-styling globalt for knapper (mindre saturation, tydeligere gråtoning, ingen aktiv klik-effekt)
- Eksport-knappen i forslagdetaljer er nu tydeligere låst visuelt ved manglende adgang
- Status-kortet i forslagdetaljer tones tydeligere ned ved manglende adgang
- Tilføjet "Låst" badge ved statusfeltet, når brugeren ikke har rettighed til at ændre status

---

## v0.9.1 — 2026-05-22

**Fix: Login-fejl pga. Firestore-regler**

- Tilføjet eksplicit Firestore-regel for `members` collection group, så session sync kan læse aktive medlemskaber ved login
- Login-fejl vises nu med mere konkret Firebase-fejltekst i frontend og logges også i konsollen under fejlsøgning
- Firestore-regler deployet igen efter rettelsen

---

## v0.9.0 — 2026-05-22

**Feature + Sikkerhed: Stram adgang på idéforslag + visning af forslagsopretter**

- Statusændringer og godkendelse af idéforslag flyttet til Firebase Cloud Functions med server-side adgangstjek
- GitHub-eksport låst til den specifikke bruger `mchoffn@hotmail.com` (både i UI og backend)
- Firestore-regler opdateret, så beskyttede proposal-felter ikke kan ændres uden korrekt adgang
- Tilføjet nye functions: `updateProposalStatus` og `approveProposal`
- Tilføjet `creatorId` og `creatorName` på `FeatureProposal`
- Ved oprettelse af forslag hentes skaberens navn fra brugerprofil (`users.name`) og gemmes på forslaget
- Opretternavn vises nu i forslagets kort i listevisning samt i detaljevisning ved siden af oprettelsestidspunkt
- Domænedokumentation for `FeatureProposal` tilføjet i `docs/specs/domain/entities.md`

---

## v0.8.0 — 2026-05-21

**Feature: Skift farvetema i hele appen**

- Tilføjet temaknap (`🎨`) i navbaren, så brugeren kan skifte mellem grønt og violet tema
- Farveskiftet påvirker hele appen via globale CSS-variabler (`:root[data-theme="violet"]`)
- Valgt tema gemmes i browserens localStorage og bevares ved genindlæsning

---

## v0.7.0 — 2026-05-21

**Feature: Bødekatalog — ny "Bøder"-fane i bundnavigationen**

- Fanen "Giv bøde" er erstattet af "Bøder" i bundnavigationen
- Alle holdmedlemmer kan se en liste over holdets aktive bødetyper med emoji, navn og beløb
- Admins kan oprette nye bødetyper (titel, beløb, emoji, beskrivelse)
- Admins kan redigere eksisterende bødetyper
- Admins kan deaktivere bødetyper (de fjernes fra listen)
- `App.tsx` udvides med `teamId`, `userRole` og `userId`-state, som populeres fra brugerens holdmedlemskab
- Ny spec: `docs/specs/features/F010-fine-rules-catalog.md`

---

## v0.6.2 — 2026-05-21

**Fix: Eksplicit flex-layout i bundnavigation**

- Tilføjet eksplicit `display: flex` på `.app-nav__button`, så emoji + label altid stables korrekt i kolonne-layout
- Ingen funktionsændring i navigation; justeringen gør layout-intentionen tydelig og robust i CSS

---

## v0.6.1 — 2026-05-21

**Fix: Bundnavigation tilbage sammen med sidemenu**

- Gendannet de 4 faste tabs i bunden (Hold, Mine, Giv bøde, Aktivitet), så de vises samtidig med venstre sidemenu
- Justeret bundnavigationen, så den ligger en smule over nederste kant på mobil
- Tilføjet sideafstand i bundnavigationen, så yderste tabs ikke ligger helt op ad skærmkanterne

---

## v0.6.0 — 2026-05-20

**Feature: Navbar med venstre sidemenu**

- Topsektionen er lavet om til en navbar med burger-menu til venstre, app-navn i midten og bruger + logout til højre
- Tilføjet foldbar venstre sidemenu med overlay, der kan åbnes/lukkes via burger-knappen
- Primær navigation er flyttet ind i sidemenuen med adminpunkter for super-admin (Idéforslag + Indstillinger)
- Versionslabel i navbaren læses nu automatisk fra nyeste versionslinje i `docs/PATCH_NOTES.md`

---

## v0.5.5 — 2026-05-21

**Fix: Header-knapper afstand**

- Tilføjet dedikeret CSS-layout klasse `.app-header__actions` med eksplicit gap for sikret spacing mellem Idéforslag og Log ud-knapper
- Samme mønster som filter-pills: utility-only gap erstattet med konkret CSS-regel

---

## v0.5.4 — 2026-05-20

**UI: Refinement af Idéforslag-layout**

- Øget vertikal afstand mellem elementer i forslags-hero-området for mindre klammert udseende
- Redesignet status-kontrolelement med horisontalt layout (label på venstre side, dropdown på højre)
- Optimeret typografi og kortkomplethed i oversigten: mindre font-size og tightere paddings
- Øget spacing mellem filter-pills med dedikeret CSS-layout klasse for garanteret synlighed
- Refineret padding/margin på kort-komponenter for bedre andel

---

## v0.5.3 — 2026-05-19

**Fix: Stabil GitHub-eksport fra Idéforslag**

- Rettet `GITHUB_REPO`-secret til korrekt repository-slug, så eksport ikke længere fejler med GitHub API 404
- Eksport-flow valideret end-to-end fra app til Cloud Function i `europe-west1`
- GitHub-metadata (inkl. `githubIssueNumber`) bevares i `featureProposals` efter succesfuld eksport for bedre sporbarhed

---

## v0.5.2 — 2026-05-17

**Fix: Login-flow og Firestore opsætning**

- Firestore-regler forenklet til "alle autentificerede brugere" (tightes før produktion)
- Super-admin kan nu logge ind uden holdmedlemskab og tilgå Idéforslag-sektionen
- Visningsnavn i header hentes nu fra Firestore-profilen (ikke Firebase Auth)
- Racecondition i registreringsflow rettet: navn gemmes korrekt via `pendingNameRef`
- Firestore composite index tilføjet for membership-collectionGroup-forespørgsel
- Dev-server port sat til 3000

---

## v0.5.1 — 2026-05-16

**Fix: Infrastruktur og login-oprydning**

- Fjernet Google-login — appen bruger udelukkende e-mail/adgangskode
- Dev-server kører nu på port 3000
- Tilføjet `firestore.indexes.json` med composite index for membership-forespørgsler (rettede generisk login-fejl for nye brugere)
- `firebase.json` opdateret til at referere index-filen

---

## v0.5.0 — 2026-05-16

**Feature: Idéforslag — opret GitHub-issues direkte fra appen**

- Ny sektion „Idéforslag“ i navigationen (kun synlig for super-admin)
- Super-admin kan oprette, redigere og følge forslag gennem livscyklus: Ny → Under vurdering → Planlagt → Implementeret → Færdig
- Manuelt „Eksporten til GitHub“-knap opretter et GitHub-issue via Firebase Cloud Function (PAT opbevares som Firebase Secret)
- Forslag med status `done`, `implemented` eller `abandoned` er låst for redigering
- Godkend-knap tilgængelig når status er `implemented`
- Tilføjet `isSuperAdmin?: boolean` til `User`-domænetypen og Firestore-konverter
- Tilføjet `canManageProposals()` til `permissions.ts`
- Firestore-regler låser `featureProposals`-kollektionen til kun super-admin
- Oprettet `firebase.json` og `functions/` med TypeScript Cloud Function til GitHub API-kald
- Opdateret `.github/ISSUE_TEMPLATE/copilot-feature-request.md` til Firebase-arkitektur

---

## v0.4.2 — 2026-05-14

**Fix: Firebase konfiguration på GitHub Pages**

- Opdateret `.github/workflows/deploy.yml` så Firebase `VITE_`-variabler injiceres fra GitHub Secrets under build
- Tilføjet valideringsstep i deploy-workflow, der fejler tydeligt hvis en nødvendig Firebase-variabel mangler
- Tilføjet runtime-validering i `src/lib/firebase.ts` med en klar fejlbesked ved manglende konfiguration
- Opdateret `README.md` med krav til `.env.local` samt nødvendige GitHub Secrets for Pages deploy

---

## v0.4.1 — 2026-05-14

**Refaktorering: generel Firestore-sikkerhedsmodel (admin-write baseline)**

- Opdateret `firestore.rules` til en mere generel model: holdmedlemmer har læseadgang, mens skrivning er begrænset til admins
- Fjernet detaljerede rolle-specifikke skriveregler i Firestore (captain/treasurer carve-outs) for at holde reglerne enklere i v1
- Beholdt `activityLog` som append-only (`create` tilladt for admin, `update/delete` blokeret)
- Opdateret `src/lib/permissions.ts`, så alle muterende handlinger følger admin-only baseline
- Opdateret `README.md` med tydelig note om nuværende implementeringspolitik samt justeret rolle-matrix
- Opdateret `.github/copilot-instructions.md`, så agent-instruktioner matcher den nye baseline

---

## v0.4.0 — 2026-05-14

**Automatisk deployment til GitHub Pages**

- Tilføjet GitHub Actions workflow til automatisk build og deploy til GitHub Pages ved push til `main`
- Workflow bruger eksisterende build-flow via `npm run build` og publicerer `dist` som Pages artifact
- Opdateret `vite.config.ts` med dynamisk `base` til GitHub Pages (`/<repo>/`) under Actions, så assets loader korrekt i produktion
- Bevarer lokal udvikling uændret med `base: /` udenfor GitHub Actions

---

## v0.3.2 — 2026-05-10

**UI-forbedring: globale semantiske stilklasser**

- Tilføjet globale UI-klasser i `src/index.css` for app-shell, sider, kort, formularfelter, knapper og bundnavigation
- Refaktoreret `src/App.tsx` til at bruge de nye semantiske stilklasser i stedet for spredte farve-utility-klasser
- Refaktoreret `src/features/auth/WelcomeAuth.tsx` til fælles styling for segmentknapper, felter og primære/sekundære handlinger
- Opdateret placeholder-skærme i `overview`, `personal`, `activity` og `fines` til at bruge fælles titel-, subtitle- og empty-state-klasser
- Gør fremtidige feature-skærme hurtigere at bygge med konsistent mobil-first styling og knapadfærd

---

## v0.3.1 — 2026-05-10

**UI-forbedring: fælles farveskema og læsbare knapper**

- Erstattet Vite-standard CSS med et fælles farvesystem via CSS-variabler i `src/index.css`
- Fjernet globale sort-på-sort knapstile og indført tilgængelige standard-knapper med tydelig kontrast
- Opdateret app-shell (`src/App.tsx`) til den nye palette for header, bundnavigation og status-skærme
- Justeret placeholder-skærme i `overview`, `personal` og `activity` til konsistente tekst- og overfladefarver
- Tilføjet mere harmonisk baggrund med subtile gradientflader til mobiloplevelsen

---

## v0.3.0 — 2026-05-10

**F008: Velkomstside + register/login for holdmedlemmer**

- Tilføjet ny feature-spec: `docs/specs/features/F008-member-welcome-auth.md`
- Tilføjet mobil-first velkomstskærm med login/registrering i `src/features/auth/WelcomeAuth.tsx`
- Implementeret e-mail/adgangskode-login og registrering i `src/lib/auth.ts`
- Beholdt Google-login som alternativ login-metode
- Tilføjet Firestore-hjælper til automatisk oprettelse af brugerprofil (`users/{uid}`)
- Tilføjet opslag af aktive medlemskaber for bruger via collection group query
- Opdateret `src/App.tsx` med auth-gate, no-membership-tilstand og logout
- Forstærket app-shell med maks bredde på 430px i auth- og hovedflow

---

## v0.2.1 — 2026-05-10

**Instruktionsopdatering: mobil-first krav gjort eksplicit**

- Opdateret `.github/copilot-instructions.md` med et eksplicit krav om mobil-first UI
- Fastlagt krav om design og verifikation ved maks viewport-bredde på 430px
- Tilføjet regel om at primært app-indhold skal forblive begrænset til mobilbredde på større skærme, medmindre en feature-spec siger andet
- Opdateret `.github/instructions/feature-development.instructions.md` med en dedikeret sektion for mobil-first implementering

---

## v0.2.0 — 2026-05-09

**Firebase-integration (scaffolding)**

- Installeret Firebase SDK (`firebase ^10.14.1`)
- Tilføjet `.env.local` med `VITE_`-prefixede konfigurationsvariabler
- Oprettet `src/lib/firebase.ts` — initialiserer Firebase app, eksporterer `db` og `auth`
- Oprettet `src/lib/auth.ts` — Google Sign-In, sign-out og auth state listener
- Oprettet `src/lib/firestore/converters.ts` — fuldt typede Firestore-konvertere for alle domæneentiteter (Timestamp ↔ ISO 8601)
- Oprettet `src/lib/firestore/refs.ts` — typede collection- og document-referencer
- Oprettet `src/lib/firestore/activityLog.ts` — `logActivity` hjælpefunktion
- Oprettet `src/lib/firestore/teams.ts`, `members.ts`, `seasons.ts`, `fineRules.ts`, `fines.ts`, `payments.ts` — dataadgangslag med atomare batch-skrivninger og ActivityLog-indgange for alle mutationer
- Oprettet `src/lib/firestore/index.ts` — re-eksporterer hele det offentlige API
- Oprettet `firestore.rules` — sikkerhedsregler der afspejler `src/lib/permissions.ts` præcist
- Membership-dokumenter bruger `userId` som Firestore-dokument-ID (muliggør `get()`-baseret rolleopslag i security rules)

---

## v0.1.0 — 2026-05-09

**Indledende projektstruktur**

- Vite 5 + React + TypeScript + TailwindCSS v4 projektopsætning
- Domænetyper (`src/types/domain.ts`) — alle centrale entiteter defineret
- Tilladelseshjælpere (`src/lib/permissions.ts`) — rollebaserede adgangsfunktioner
- Hjælpefunktioner (`src/lib/utils.ts`) — MobilePay deep-link, DKK-formattering, relative tidsstempler
- App-skal med mobil-first bundnavigation (4 faner)
- Placeholder-komponenter for alle 4 skærme
- Feature-specifikationer F001–F007 for al planlagt funktionalitet
- Domæneentitetspec og flowdiagrammer
- GitHub Copilot-agenter: spec-writer, feature-implementer, review, firebase-scaffolder
- GitHub Copilot-instruktioner: domain-types, feature-development, spec-writing
- Patchnote-proces oprettet (denne fil)
