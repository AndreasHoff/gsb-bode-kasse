# F033 SHIP PLAN – Produktionsdeploy Checklist

**Status:** ✅ **GODKENDT TIL SHIP**  
**Version:** 1.8.0  
**Dato:** 4. december 2026

---

## 📋 F033 SIMPLIFIED ARCHITECTURE

**Cloud Scheduler:**
- ✅ **ONLY 1 Cloud Function:** `chargeOutstandingFineInterest`
  - Runs DAILY at 00:01 CET
  - Charges 5 DKK interest if approved InterestRun exists

**Admin Manual Control:**
- ✅ **InterestRun Creation:** Manual via script (`create-test-interest-run.ts`)
  - Admin decides WHEN to trigger monthly review
  - Gives full control over timing (not automated 1st of month)
  
- ✅ **Approval:** Via UI (`AdminInterestRunReview`)
  - Admin reviews candidates
  - Exempts members as needed
  - Approves to start charging

**Result:** Admin has full control, charging is fully automated once approved.

---

## 2. DEPLOYMENT STEPS

### **Step 1: Deploy Cloud Functions**

```bash
cd functions
npm install
npm run build
firebase deploy --only functions
```

✅ Firebase automatically creates Cloud Scheduler job for `chargeOutstandingFineInterest`

**Verification:**
- [ ] Go to Google Cloud Console → Cloud Scheduler
- [ ] You should see 1 job: `chargeOutstandingFineInterest`
  - Schedule: "1 0 * * *" (00:01 daily)
  - Status: Enabled
  - Next run: in future

### **Step 2: Deploy Frontend**

```bash
npm run build
firebase deploy --only hosting
```

### **Step 3: Create First Monthly InterestRun**

Admin must manually create the InterestRun (or it's auto-created on 1st if you want to add the cloud function back):

```bash
npx tsx create-test-interest-run.ts
```

Or add it via UI if you build a "Create Monthly Run" button later.

## 3. MANUAL TEST WORKFLOW

### **Setup Phase (Before 1st of Month)**

```bash
# Admin manually creates InterestRun for previous month:
npx tsx create-test-interest-run.ts
```

Firestore now has:
```
teams/{teamId}/interestRuns/{runId}
  - status: "pending_review"
  - month: "2026-11"
  - candidateUserIds: [user1, user2, ...]
```

### **Review Phase (1st of Month)**

Admin logs into app:
1. Hold-fanen → sees amber banner: "Renter for 2026-11 afventer godkendelse"
2. Klik "Gennemgå →" → AdminInterestRunReview opens
3. Review candidates, exempt if needed
4. Klik "Opkræv renter for X kandidater" → Approves run

Firestore now has:
```
teams/{teamId}/interestRuns/{runId}
  - status: "approved"
  - approvedBy: "{adminId}"
  - approvedAt: "{timestamp}"

teams/{teamId}/interestCharges/{chargeId}  (X documents created)
  - chargedOn: "2026-12-01"
  - month: "2026-11"
  - amount: 5
```

### **Daily Charging Phase (2nd–31st)**

Cloud Function `chargeOutstandingFineInterest` runs automatically at 00:01 CET:

```
2026-12-02 00:01 → Creates InterestCharge for each eligible member (day 2)
2026-12-03 00:01 → Creates InterestCharge for each eligible member (day 3)
... (continues daily)
2026-12-31 00:01 → Creates InterestCharge for each eligible member (day 31)
```

Result: Each member accumulates 5 DKK × 31 days = 155 DKK in December

### **Next Month (1st of Next Month)**

Admin manually creates next InterestRun and repeats approval flow.

---

## 📞 SUPPORT & RUNBOOK

### **If Something Goes Wrong:**

**Scenario: Charges created but balance not updated**
- Charges are immutable and correct ✅
- Balance is display-only
- **Recovery:** Soft-delete erroneous charges; recalculate balances via manual query or weekly job

**Scenario: Duplicate charges on same day**
- Deterministic ID prevents duplicates ✅
- If duplicates exist: check Firestore indexes are deployed

**Scenario: Scheduler didn't run**
- Check Cloud Scheduler job is "Enabled" in Google Cloud Console
- Check Cloud Function logs for errors
- Manual fallback: Run `npx tsx charge-interest-daily.ts` locally (see docs/review/F033-handoff.md)

---

## 🗂️ REFERENCE DOCUMENTATION

- **Review Checklist:** `docs/review/F033-review-checklist.md`
- **Handoff Notes:** `docs/review/F033-handoff.md`
- **Final Review Report:** `docs/review/F033-FINAL-REVIEW.md`
- **Code Review:** Review-agentens findings (see above)
- **Spec:** `docs/specs/features/F033-verified-interest-charges.md`

---

## ✅ SIGN-OFF

**Deployment Ready:** YES  
**Risk Level:** LOW  
**Confidence:** 72%

**When you've completed all checkboxes above, F033 is live in production.** 🎉

---

**Last Updated:** 4. december 2026  
**Updated By:** Review Agent
