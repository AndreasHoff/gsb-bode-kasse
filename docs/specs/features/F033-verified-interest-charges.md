# F033 – Verified Interest Charges

## Problem

F029 introducerede automatiske daglige rentegebyrer på ubetalte bøder fra forrige måned. I praksis har det vist sig ureliabelt af to årsager:

1. **Betalingsstatus kan være forkert.** Betalinger sker via MobilePay Box – et eksternt deep-link som appen ikke kan verificere. Et medlem kan have betalt direkte i MobilePay uden at vende tilbage til appen og bekræfte. Betalingsposten forbliver `unpaid` i Firestore, og systemet kan ikke skelne dette fra en reel ubetalt bøde. Renter opkrævet på denne baggrund er uberettigede og kræver manuel oprydning.
2. **Den automatiske scheduler har tekniske fejl.** `claimed`-status blokerer ikke renter, `month`-feltet mangler på oprettede rentegebyrer, datoberegningen fejler på den 1. i måneden pga. UTC/dansk tidszone-mismatch, og idempotens er ikke transaktionelt garanteret.

Resultatet er, at hverken admin eller medlemmer kan stole på, at et rentegebyr er berettiget.

## Goal

Admin verificerer og godkender månedlig rente inden den opkræves, så der aldrig oprettes et rentegebyr på tvivlsomt grundlag, og så systemet kan fungere automatisk over tid uden løbende vedligeholdelse.

## Actors

- **Admin** – verificerer ubetalte bøder og godkender renteberegning
- **Medlem** – ser og betaler opkrævede rentegebyrer
- **System** – genererer rentekandidater og opretter godkendte gebyrer

## Preconditions

- Et team har en aktiv sæson.
- Mindst ét aktivt medlem har én eller flere ikke-slettede bøder med `createdAt` i en foregående kalendermåned og ingen `approved`-betaling der dækker gælden.
- Admin er logget ind med admin-rolle i teamet.

---

## Flow

### Flow A – Månedlig afstemning og rentegodkendelse (admin)

**Hvornår:** Fra den 1. i en ny måned indtil admin godkender eller afviser rente-kørslen.

1. Den 1. hvert måned kl. 00:01 dansk tid opretter systemet en `InterestRun`-post for teamet med status `pending_review`.
   - Systemet beregner en liste over *kandidater*: aktive medlemmer der har ubetalte bøder fra forrige kalendermåned med beløb > 0 DKK, og som ikke har en aktiv `pending`-, `claimed`- eller `approved`-betaling der dækker gælden.
   - `InterestRun` gemmer kandidatlisten, men opretter **ikke** rentegebyrer endnu.
2. Admin åbner admin-panelet. Der vises et fremhævet banner:
   > "📋 Renter for november afventer godkendelse – 3 medlemmer er kandidater. Gennemgå inden opkrævning."
3. Admin navigerer til "Rentegebyr" og vælger fanen "Afventer godkendelse".
4. Systemet viser kandidatlisten:
   - Ét kort pr. kandidat med: medlemsnavn, ubetalte bøder (titel, beløb, dato), samlet skyldigt beløb, og betalingsstatus (fx "afventer – klaget" eller "ubetalt").
   - Knapper: **"Fritag"** (fjern fra rente-kørslen), **"Godkend alle"**, **"Opkræv"**.
5. Admin gennemgår listen og sammenholder med MobilePay-historikken:
   - Hvis et medlem faktisk har betalt: admin trykker "Fritag" og vælger årsag ("Betalt uden for app", "Enighed om fritagelse"). Systemet tilføjer `userId` til `InterestRun.excludedUserIds`, opretter en `interest.exempted`-ActivityLog og fjerner kandidaten fra listen.
     - **Fritagelse påvirker ikke den underliggende betalingspost.** Hvis gælden faktisk er betalt, bør admin desuden manuelt afstemme betalingen via det eksisterende afstemningsflow (F015), så `outstandingBalance` opdateres korrekt.
   - Hvis et medlem ikke har betalt: admin lader kandidaten stå.
6. Når admin er færdig med afstemningen, trykker admin **"Opkræv renter"**:
   - Systemet opretter ét `InterestCharge`-dokument pr. tilbageværende kandidat i en atomisk batch.
   - Hvert gebyr indeholder: `userId`, `teamId`, `seasonId`, `amount: 5`, `chargedOn` (dagens dato), `month` (forrige måneds YYYY-MM), `triggeringFineIds[]` (de bøde-ID'er der udløste gebyret).
   - `InterestRun`-status sættes til `approved`.
   - For hvert berørt medlem opdateres `UserSeasonBalance.interestBalance` med +5 DKK atomisk.
   - En `interest.charged`-ActivityLog-post oprettes pr. gebyr.
7. Admin ser bekræftelse: "5 DKK opkrævet for 3 medlemmer."

**Alternativ: Admin afviser hele rente-kørslen**

6b. Admin trykker **"Spring over"**:
   - `InterestRun`-status sættes til `skipped`.
   - Ingen rentegebyrer oprettes denne måned.
   - Ingen konsekvenser for fremtidige måneder.

---

### Flow B – Automatisk opfølgende opkrævning (system)

**Hvornår:** Dagligt, fra dagen efter en godkendt `InterestRun` og fremad, så længe der stadig er ubetalte bøder fra samme måned.

1. Systemet kører dagligt kl. 00:01 dansk tid.
2. For hvert team kontrollerer systemet om der eksisterer en `approved` `InterestRun` for forrige måned.
3. For hvert aktivt medlem med en uafsluttet renteforpligtelse fra forrige måned:
   - Pre-filter: `UserSeasonBalance.outstandingBalance` > 0 (hurtig feltlæsning; filtrerer åbenlyse nul-gæld-tilfælde fra).
   - Kontrollér at mindst én ikke-slettet bøde med beløb > 0 DKK har `createdAt` i forrige kalendermåned (datosammenligning i dansk tidszone).
   - Kontrollér at ingen aktiv `pending`-, `claimed`- eller `approved`-betaling dækker gælden.
   - Kontrollér at der ikke allerede er oprettet et `InterestCharge` for denne kombination af `(userId, teamId, month, chargedOn)`.
4. Opretter atomisk: `InterestCharge` + `interest.charged`-ActivityLog + opdater `UserSeasonBalance.interestBalance`.
5. Logger samlet resultat (antal opkrævede, antal sprunget over, eventuelle fejl).

**Betingelser der stopper daglig opkrævning for et givet medlem:**
- Betalingen er `approved` (gælden er afgjort).
- Betalingen er `claimed` (admin skal verificere – rente stopper mens det afventes).
- Betalingen er `pending` (medlem har startet betalingsflow – rente stopper).
- Bøden er soft-deleted (`deletedAt` sat).
- Bødens beløb er 0 DKK.
- Sæsonen er ikke længere aktiv.

---

### Flow C – Medlem ser og betaler rentegebyrer

Ingen ændring i forhold til F029. Rentegebyrer vises i "Mine bøder" og kan betales samlet med øvrige bøder via MobilePay Box.

---

## Edge Cases

- **Kandidat har `pending`-betaling ved tidspunktet for admin-gennemgang:** Systemet markerer kandidaten med en advarsel ("Betaling afventer – rente pauset"). Admin bør ikke inkludere denne kandidat i den aktuelle rente-kørsel.
- **Admin godkender rente-kørslen, men en kandidats betaling godkendes af en anden admin i samme sekund:** `InterestCharge`-oprettelse kontrollerer betalingsstatus i samme transaktion. Kandidaten springes over hvis status er `approved` ved skrivningstidspunktet.
- **Ingen kandidater:** Systemet opretter stadig en `InterestRun` med `candidateUserIds: []` og sætter status automatisk til `skipped`. Admin notificeres ikke.
- **Sæsonen lukkes midt i en måned:** Systemet stopper daglig opkrævning for det pågældende team. Eksisterende gebyrer forbliver uændrede.
- **Admin fritager et medlem, men det viser sig at de alligevel ikke har betalt:** Admin kan manuelt oprette et rentegebyr fra næste måneds rente-kørsel. Der er ingen automatisk backfill.
- **Daglig opkrævning fejler midtvejs:** Idempotent: efterfølgende kørsler vil ikke dobbelt-opkræve, da `(userId, teamId, month, chargedOn)`-kombinationen allerede er i Firestore. Fejlende teamkørsler logges og fortsætter til næste team.
- **To samtidige scheduler-kørsler (fx manuel genstart):** Idempotens håndhæves med et deterministisk Firestore-dokument-ID baseret på `${teamId}_${userId}_${month}_${chargedOn}`, så en eventuel race-condition ikke kan oprette duplikater.

---

## Acceptance Criteria

- Den 1. i en ny måned oprettes automatisk en `InterestRun` med status `pending_review` for hvert team med aktive kandidater.
- Admin ser et fremhævet banner i app'en, så længe en `InterestRun` afventer godkendelse.
- Admin kan gennemgå kandidatlisten og fritager individuelle medlemmer med en årsag.
- Fritagelse tilføjer `userId` til `InterestRun.excludedUserIds` og opretter en `interest.exempted`-ActivityLog. Den underliggende betalingspost påvirkes ikke af fritagelsen alene.
- Kun kandidater der ikke er fritaget, og som stadig er ubetalte ved godkendelsestidspunktet, modtager et `InterestCharge`.
- Hvert `InterestCharge` indeholder: `userId`, `teamId`, `seasonId`, `amount: 5`, `chargedOn` (YYYY-MM-DD, dansk tidszone), `month` (YYYY-MM), `triggeringFineIds[]`, `reason: "monthly_outstanding_fine_interest"`.
- En `interest.charged`-ActivityLog-post oprettes atomisk med hvert gebyr.
- `UserSeasonBalance.interestBalance` opdateres atomisk ved oprettelse og soft-deletion af `InterestCharge`.
- Daglig opkrævning kører kun, hvis en godkendt `InterestRun` eksisterer for forrige måned.
- `pending`, `claimed` og `approved`-betalinger blokerer alle yderligere daglige rentegebyrer.
- Soft-deleted bøder og 0 DKK-bøder genererer ikke renter.
- Idempotens: samme `(userId, teamId, month, chargedOn)`-kombination kan aldrig producere mere end ét `InterestCharge`, heller ikke ved gentagne kørsler.
- Alle datoberegninger (kørselsdato, forrige måned, bødernes oprettelsesmåned) benytter `Europe/Copenhagen`-tidszone.
- Admin kan springe en måneds rente-kørsel over; dette skaber ikke rente-efterslæb til næste måned.
- Eksisterende `InterestCharge`-poster fra F029 bevares og kræver ingen migration (undtagen potentielt backfill af `month`-feltet, som håndteres separat).

---

## Domain Model Changes

### Ny entitet: `InterestRun`

Én post pr. team pr. måned. Sporer tilstand for admin-godkendelsesflowet.

```ts
interface InterestRun {
  id: string;                      // Deterministisk: "${teamId}_${month}"
  teamId: string;
  seasonId: string;
  month: string;                   // YYYY-MM (måneden gælden er fra)
  status: "pending_review" | "approved" | "skipped";
  candidateUserIds: string[];      // Beregnet af systemet ved oprettelse
  excludedUserIds: string[];       // Fjernet af admin (fritaget)
  chargesCreated: number;          // Opdateres når gebyrer oprettes
  approvedBy?: string;             // userId for godkendende admin
  approvedAt?: string;             // ISO 8601
  createdAt: string;               // ISO 8601
}
```

**Firestore-sti:** `teams/{teamId}/interestRuns/{interestRunId}`

---

### Ændret entitet: `InterestCharge`

Tilføjer `triggeringFineIds[]` og justerer `reason`-værdien for fremtidige gebyrer.

```ts
interface InterestCharge {
  id: string;                      // Deterministisk: "${teamId}_${userId}_${month}_${chargedOn}"
  userId: string;
  teamId: string;
  seasonId: string;
  amount: number;                  // Altid 5 DKK
  chargedOn: string;               // YYYY-MM-DD (dansk tidszone)
  month: string;                   // YYYY-MM (måneden gælden er fra) — var manglende i F029
  triggeringFineIds: string[];     // NYT: hvilke bøder der udløste gebyret
  reason: string;                  // "monthly_outstanding_fine_interest"
  createdAt: string;
  deletedAt?: string;
}
```

---

### Ændret entitet: `UserSeasonBalance`

Tilføjer `interestBalance` til separat sporring af ubetalte rentegebyrer.

```ts
interface UserSeasonBalance {
  // ... eksisterende felter
  interestBalance: number;         // NYT: sum af ubetalte InterestCharge-beløb (DKK)
}
```

Opdateres atomisk (+5) ved oprettelse af `InterestCharge`, og (-5) ved soft-deletion eller `approved`-betaling der dækker gebyret.

---

### Ændret entitet: `Payment`

`claimed`-status dokumenteres formelt som en del af betalings-state-maskinen.

**PaymentStatus** (opdateret):
```
unpaid → pending → claimed → approved
                           ↘ disputed → unpaid (nyt betalingsforsøg muligt)
```

- `claimed` — Medlem har bekræftet "Jeg har betalt"; afventer admin-godkendelse.
- `claimed` blokerer rentegebyrer på samme måde som `pending` og `approved`.

---

### Ny ActivityLog-handling

| Action | Hvornår |
|--------|---------|
| `interest.run.created` | Systemet opretter en `InterestRun` |
| `interest.run.approved` | Admin godkender rente-kørslen |
| `interest.run.skipped` | Admin springer over eller ingen kandidater |
| `interest.exempted` | Admin fritager et specifikt medlem fra en rente-kørsel |

Eksisterende `interest.charged` og `interest.deleted` bevares uændret.

---

## Erstatter

Denne spec erstatter **implementeringen** af F029. F029-specens forretningslogik (hvornår renter gælder, 5 DKK pr. dag, sæsonscoping) videreføres uændret. Eksisterende `InterestCharge`-data bevares.

Konkrete ændringer i F029-implementeringen:
- Cloud Function ændres fra daglig kørsel-med-auto-opkrævning til: månedlig `InterestRun`-oprettelse (1.) + daglig opkrævning kun ved godkendt run.
- `claimed`-status tilføjes som blokerende betingelse.
- `month`-felt skrives på alle nye gebyrer.
- Datoberegning flyttes til dansk tidszone.
- Idempotens håndhæves med deterministisk dokument-ID.

## Referencer

- [F029 – Daily Interest on Outstanding Fines](./F029-daily-interest-on-outstanding-fines.md) (original spec, implementering erstattes)
- [F024 – Balance Tracking Per Season](./F024-balance-tracking-per-season.md) (`UserSeasonBalance`-udvidelse)
- [F032 – Payment Claim Verification](./F032-payment-claim-verification.md) (`claimed`-status og admin-godkendelsesflow)
- [F015 – Payment Reconciliation & Refunds](./F015-payment-reconciliation-refunds.md) (`payment.reconciled`-aktion ved fritagelse)
