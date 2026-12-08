import type { ActivityAction } from "../../../functions/src/activity-contract";
import type { ActivityFeedEntry } from "../../types/domain";
import { formatAmount } from "../../lib/utils";

export const activityLabels: Record<ActivityAction, string> = {
  "fine.assigned": "Bøde tildelt",
  "fine.deleted": "Bøde slettet",
  "fine.restored": "Bøde gendannet",
  "fine.memberRemoved": "Spiller fjernet fra bøde",
  "rule.created": "Bøderegel oprettet",
  "rule.updated": "Bøderegel opdateret",
  "rule.deactivated": "Bøderegel deaktiveret",
  "rule.proposal_created": "Bøderegel foreslået",
  "rule.proposal_approved": "Forslag godkendt",
  "rule.proposal_denied": "Forslag afvist",
  "payment.initiated": "Betaling registreret",
  "payment.claimed": "Betaling meldt som betalt",
  "payment.approved": "Betaling godkendt",
  "payment.denied": "Betaling afvist",
  "payment.disputed": "Betaling markeret som omtvistet",
  "payment.refunded": "Betaling refunderet",
  "payment.reconciled": "Betaling afstemt",
  "interest.charged": "Rentegebyr tilskrevet",
  "interest.deleted": "Rentegebyr fjernet",
  "member.added": "Medlem tilføjet",
  "member.roleChanged": "Medlemsrolle ændret",
  "member.removed": "Medlem fjernet",
  "season.created": "Sæson oprettet",
  "season.closed": "Sæson lukket",
  "credit.tournament_awarded": "Turneringskredit tildelt",
  "credit.applied": "Turneringskredit brugt",
  "credit.expired": "Turneringskredit udløbet",
};

const chargeDate = new Intl.DateTimeFormat("da-DK", { dateStyle: "medium", timeZone: "UTC" });

export function describeActivity(entry: ActivityFeedEntry): string {
  const details = [entry.title, entry.subjectNames.join(", ")];
  if (entry.amount !== undefined) details.push(formatAmount(entry.amount));
  if (entry.action === "payment.initiated") details.push("Afventer godkendelse");
  if (entry.chargedOn) {
    const date = new Date(`${entry.chargedOn}T00:00:00Z`);
    if (Number.isFinite(date.getTime())) details.push(chargeDate.format(date));
  }
  return details.filter(Boolean).join(" · ");
}
