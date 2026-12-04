# F033 Handoff – Verified Interest Charges

**Dato:** 2. december 2026  
**Status:** Implementering gennemført, klar til visuel test og commit

---

## Hvad er F033

Et redesign af rentegebyr-systemet. I stedet for at automatisk opkræve renter dagligt uden kontrol, kræver det nu:

1. Systemet opretter den 1. i måneden en `InterestRun` med en kandidatliste
2. Admin gennemgår listen, fritager betalte-men-ikke-registrerede medlemmer, og godkender
3. Daglig scheduler kører derefter — men kun hvis en godkendt `InterestRun` eksisterer

Spec: `docs/specs/features/F033-verified-interest-charges.md`

---

## Hvad er implementeret

### Nye filer
- `src/lib/firestore/interest-runs.ts` — service: `getInterestRunForMonth`, `getPendingInterestRunForTeam`, `exemptMemberFromInterestRun`, `approveInterestRun`, `skipInterestRun`
- `src/features/interest-charges/AdminInterestRunReview.tsx` — UI-komponent til gennemgang
- `create-test-interest-run.ts` — hjælpescript i projektroden til test

### Ændrede filer
| Fil | Hvad |
|-----|------|
| `src/types/domain.ts` | Ny `InterestRun` + `InterestRunStatus`, `triggeringFineIds` på `InterestCharge`, `interestBalance` på `UserSeasonBalance` |
| `src/lib/permissions.ts` | `canManageInterestRuns()` |
| `src/lib/firestore/converters.ts` | `InterestRunDoc` + converter, `InterestChargeDoc` udvidet, `UserSeasonBalanceDoc` udvidet |
| `src/lib/firestore/refs.ts` | `interestRunsCol()`, `interestRunDoc()` |
| `src/lib/firestore/index.ts` | Eksporterer de 5 nye service-funktioner |
| `src/features/interest-charges/AdminInterestCharges.tsx` | Pendant-banner + "Gennemgå"-knap + review-view |
| `src/features/settings/AdminSettings.tsx` | Ny "Rentegebyr"-fane med `AdminInterestCharges` |
| `src/features/overview/TeamOverview.tsx` | Henter `pendingInterestRun`, viser amber-banner |
| `src/features/interest-charges/interest-charges.css` | Styles til review-flow og banner |
| `src/features/overview/team-overview.css` | `interest-run-notification` amber-banner |
| `functions/src/index.ts` | Ny `createMonthlyInterestRun` + rewritten `chargeOutstandingFineInterest` |
| `docs/specs/domain/entities.md` | `InterestRun`-sektion, opdateret `InterestCharge` og `UserSeasonBalance` |
| `docs/PATCH_NOTES.md` | v1.8.0-entry |
| `package.json` | `1.7.4` → `1.8.0` |

### TypeScript
Nul fejl i både frontend (`npx tsc --noEmit`) og functions (`cd functions && npx tsc --noEmit`).

---

## Testscenarie (klar til at udføre nu)

En test-`InterestRun` for november 2026 er oprettet i Firestore via `create-test-interest-run.ts`.

**Forventet testflow:**
1. `npm run dev` → log ind som admin
2. Hold-fanen → amber-banner "Renter for 2026-11 afventer godkendelse" med "Gennemgå →"-knap
3. Klik "Gennemgå →" → sender til Indstillinger
4. Klik fanen "Rentegebyr" → se kandidatliste + "Gennemgå nu →"-knap
5. Klik "Gennemgå nu →" → `AdminInterestRunReview` åbner
6. Test "Fritag"-knap på ét kandidat-kort
7. Test "Opkræv renter for X kandidater"-knap → opretter `InterestCharge`-dokumenter
8. Test "Spring over"-knap (sæt run til `skipped`)

**Oprydning efter test:**
```bash
npx tsx create-test-interest-run.ts --delete
```

---

## Kendte tekniske detaljer til næste agent

### `getFines` i `AdminInterestRunReview`
Henter ALLE fines for teamet, filtrerer derefter client-side. Acceptabelt for små hold. Hvis teamet vokser, bør der tilføjes et Firestore-query med `where("seasonId", "==", seasonId)`.

### `approveInterestRun` — interestBalance-opdatering
Opdaterer `UserSeasonBalance.interestBalance` med en separat `updateDoc` per bruger efter batch-commit. Det er ikke atomisk i én batch. Risiko: minimal (chargen eksisterer allerede, balance-tal bruges kun til visning). En fremtidig optimering kan slå det sammen i ét batch.

### `createMonthlyInterestRun` — ingen Firestore-index kræves endnu
Cloud Functionens query på `interestRuns` med `where("month", "==", ...)` og `where("status", "==", "approved")` kræver et Firestore-komposit-indeks. Tilføj dette til `firestore.indexes.json` før funktionen deployes til produktion:
```json
{
  "collectionGroup": "interestRuns",
  "queryScope": "COLLECTION",
  "fields": [
    { "fieldPath": "month", "order": "ASCENDING" },
    { "fieldPath": "status", "order": "ASCENDING" }
  ]
}
```

### `AdminInterestCharges.tsx` — repareret duplikat
Filen var korrupt (den gamle version var appended to gange). Den er nu ren med præcis 499 linjer og ét `export default`.

---

## Hvad der mangler (ikke blokerende for test)

1. **Firestore-index** til `interestRuns` (se ovenfor) — kræves ved deploy af Cloud Functions
2. **Visuel Playwright-validering** — skal tages som screenshots ved 430px bredde
3. **Enhedstest** — ingen test for `interest-runs.ts` endnu. Prioriterede testcases:
   - `claimed` blokerer opkrævning
   - Deterministisk idempotens (samme dato → ingen dobbelt)
   - Fritagelse er idempotent
   - 0 DKK-bøde genererer ikke rente
   - Soft-deleted bøde genererer ikke rente
4. **Git commit** — ingen commits er lavet endnu i denne session

---

## Næste agent: hvad du skal gøre

1. Læs `docs/specs/features/F033-verified-interest-charges.md`
2. Kør `npx tsc --noEmit` for at bekræfte zero fejl
3. Kør `npm run dev` og test flowet som beskrevet ovenfor
4. Tag Playwright-screenshots ved 430px
5. Tilføj Firestore-index til `firestore.indexes.json`
6. Commit alle ændringer:
```bash
git add -A
git commit -m "feat: implement F033 verified interest charges

- Monthly InterestRun with admin approval gate
- Daily scheduler only charges after approved run
- claimed status blocks interest
- Deterministic InterestCharge IDs (idempotent)
- Copenhagen timezone throughout
- month field on all new charges
- triggeringFineIds on each InterestCharge
- Admin review UI: candidate list, exempt, approve, skip
- Rentegebyr tab in AdminSettings
- Banner in TeamOverview and AdminInterestCharges

Co-authored-by: Copilot <223556219+Copilot@users.noreply.github.com>"
```
7. (Valgfrit) Skriv enhedstest i `src/lib/firestore/interest-runs.test.ts`
