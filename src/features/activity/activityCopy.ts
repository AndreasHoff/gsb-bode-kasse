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
  "rule.proposal_withdrawn": "Forslag trukket tilbage",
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
  "member.deactivated": "Medlem gjort inaktivt",
  "member.reactivated": "Medlem gjort aktivt",
  "member.removed": "Medlem fjernet",
  "season.created": "Sæson oprettet",
  "season.closed": "Sæson lukket",
  "credit.tournament_awarded": "Turneringskredit tildelt",
  "credit.applied": "Turneringskredit brugt",
  "credit.expired": "Turneringskredit udløbet",
};

const roleLabels = { admin: "Administrator", member: "Medlem" };

const chargeDate = new Intl.DateTimeFormat("da-DK", { dateStyle: "medium", timeZone: "UTC" });

export function describeActivity(entry: ActivityFeedEntry): string {
  const details = [entry.title, entry.subjectNames.join(", ")];
  if (entry.amount !== undefined) {
    details.push(entry.previousAmount === undefined
      ? formatAmount(entry.amount)
      : `${formatAmount(entry.previousAmount)} → ${formatAmount(entry.amount)}`);
  }
  if (entry.role) {
    details.push(entry.previousRole
      ? `${roleLabels[entry.previousRole]} → ${roleLabels[entry.role]}`
      : roleLabels[entry.role]);
  }
  if (entry.appliedImmediately !== undefined) {
    details.push(entry.appliedImmediately ? "Brugt med det samme" : "Gemt til senere");
  }
  if (entry.action === "payment.initiated") details.push("Afventer godkendelse");
  if (entry.chargedOn) {
    const date = new Date(`${entry.chargedOn}T00:00:00Z`);
    if (Number.isFinite(date.getTime())) details.push(chargeDate.format(date));
  }
  return details.filter(Boolean).join(" · ");
}
