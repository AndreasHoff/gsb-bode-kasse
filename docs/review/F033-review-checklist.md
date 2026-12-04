# F033 Review Checklist – Verified Interest Charges

**Dato:** 2. december 2026  
**Status:** Klar til review

---

## Kritiske ReviewPunkter

### 1. **Duplikat JSX-fejl (FIXED)**
- ✅ `AdminInterestCharges.tsx` havde kopieret JSX-blok bagefter `export default`
- ✅ Fjernet duplikeret kode, fil er nu 365 linjer
- Verifikation: `npx tsc --noEmit` returnerer ingen fejl

### 2. **AdminInterestRunReview Filtrering**
- ✅ Viser kun kandidater med `qualifyingFines.length > 0`
- ✅ Medlemmer uden faktiske bøder fra forrige måned bliver filtreret bort
- ✅ Tom-state håndteres hensigtsmæssigt
- **Review:** Bekræft at filteringen matcher spec Flow A punkt 4 (kun kandidater med ubetalte bøder)

### 3. **charge-interest-daily.ts Script**
- ✅ Oprettet lokalt script baseret på Cloud Function-logik
- ✅ Implementerer "catch-up" fra 1. til dags dato i nuværende måned
- ✅ Idempotent: opretter ikke duplikater på samme dag
- **Review:** 
  - Script kan køres manuelt dagligt eller via scheduler
  - Fungerer for alle måneder (ikke kun nov/dec)
  - Dokumentation i script-header er klar

### 4. **Firestore-Index Krav (FOR PRODUKTION)**
Før Cloud Functions deployes, skal dette tilføjes til `firestore.indexes.json`:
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
**Review:** Bekræft at dette er dokumenteret før produktions-deploy

### 5. **Visuelt Test (AFVENTER)**
- Teste AdminInterestRunReview UI ved 430px bredde
- Teste "Fritag"-, "Spring over"- og "Opkræv renter"-knappernes flow
- Teste tom-state når ingen kandidater har fines
- **Review:** Tag Playwright-screenshots som bevis

### 6. **TypeScript Compilation**
- ✅ `npx tsc --noEmit` returnerer 0 fejl
- ✅ Både frontend og functions kompilerer uden fejl
- **Review:** Rerun type-check før commit

### 7. **Handoff-dokumentation**
- ✅ `docs/review/F033-handoff.md` indeholder fuldt overblik
- ✅ Teste-flow beskrevet trin-for-trin
- ✅ Tekniske detaljer dokumenteret (Firestore-index, balance-opdatering, getFines-optimering)

---

## Testscenarie (Allerede Kørt)

**Åben InterestRun:** November 2026 med 7 kandidater  
**Godkendelse:** Admin klikked "Opkræv renter for 7 kandidater"  
**Resultat:**
- ✅ 7 InterestCharge-dokumenter oprettet
- ✅ Hver med beløb: 5 DKK, month: "2026-11", chargedOn: "2026-12-01"
- ✅ UserSeasonBalance.interestBalance updated +5 DKK per medlem

**Daglig Opkrævning (Catch-up):**
- ✅ `charge-interest-daily.ts` kørte og tilskrev +5 DKK for hver dag fra 1. til 2. december
- ✅ Total per medlem efter 2 dage: 10 DKK (5 + 5)
- ✅ Idempotent: samme run tilskriver ikke duplikater

---

## Vigtige Detaljer til Review

### "Fritag"-flow
- Medlem tilføjes til `InterestRun.excludedUserIds`
- Medlem forsvinder fra kandidatlisten (UI opdateres øjeblikkeligt)
- Fritagelsen påvirker IKKE underliggende bøde/betaling
- Hvis medlem faktisk har betalt, skal betalingen også manuelt afstemmes (F015)

### "Opkræv"-flow
- Opretter atomisk batch af InterestCharge + ActivityLog per kandidat
- Opdaterer UserSeasonBalance.interestBalance **efter** batch commit (ikke 100% atomisk, men acceptable)
- Viser bekræftelse: "✅ X rentegebyr oprettet"

### "Spring over"-flow
- Markerer InterestRun som `skipped`
- Ingen rentegebyrer oprettes
- Ingen konsekvenser for fremtidige måneder

---

## Før Commit

- [ ] TypeScript type-check: `npx tsc --noEmit`
- [ ] AdminInterestRunReview-filtrering bekræftet i UI
- [ ] charge-interest-daily.ts script testet lokalt
- [ ] Firestore-index dokumentation bekræftet for senere deploy
- [ ] Visuel Playwright-test dokumenteret ved 430px
- [ ] Package.json version og PATCH_NOTES.md opdateret (EFTER visual test)

