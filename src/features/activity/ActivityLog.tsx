import { useCallback, useEffect, useId, useRef, useState } from "react";
import type { ActivityAction } from "../../../functions/src/activity-contract";
import type { ActivityFeedEntry } from "../../types/domain";
import { getActivityFeedPage, type FeedCursor } from "../../lib/firestore/activityFeed";
import { getMemberships, getUsersByIds } from "../../lib/firestore";
import { formatRelativeTime } from "../../lib/utils";
import { activityLabels, describeActivity } from "./activityCopy";
import "./ActivityLog.css";

interface ActivityLogProps {
  teamId: string;
  onOpenMember?: (id: string, name: string) => Promise<void>;
}

const freshnessMs = 30_000;

export default function ActivityLog({ teamId, onOpenMember }: ActivityLogProps) {
  const filterId = useId();
  const [entries, setEntries] = useState<ActivityFeedEntry[]>([]);
  const [action, setAction] = useState<ActivityAction | "">("");
  const [memberId, setMemberId] = useState("");
  const [activeMembers, setActiveMembers] = useState<Set<string>>(new Set());
  const [memberOptions, setMemberOptions] = useState<Record<string, string>>({});
  const [cursor, setCursor] = useState<FeedCursor>();
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState("");
  const [contextError, setContextError] = useState("");
  const request = useRef(0);
  const lastRefresh = useRef(0);
  const pagination = useRef(false);

  const refresh = useCallback(async (reset = false) => {
    const current = ++request.current;
    setLoading(true);
    setLoadingMore(false);
    setError("");
    setContextError("");
    if (reset) {
      setEntries([]);
      setCursor(undefined);
    }
    try {
      const result = await getActivityFeedPage(teamId, { action: action || undefined, memberId: memberId || undefined });
      if (current !== request.current) return;
      setEntries(result.entries);
      setCursor(result.next);
      lastRefresh.current = Date.now();
      pagination.current = false;
    } catch {
      if (current === request.current) setError("Kunne ikke hente historik. Prøv igen.");
    } finally {
      if (current === request.current) setLoading(false);
    }
  }, [action, memberId, teamId]);

  useEffect(() => {
    void refresh(true);
    return () => { request.current++; };
  }, [refresh]);

  useEffect(() => {
    let cancelled = false;
    void getMemberships(teamId)
      .then((memberships) => {
        if (!cancelled) setActiveMembers(new Set(memberships.filter((member) => member.isActive).map((member) => member.userId)));
        return getUsersByIds(memberships.map((member) => member.userId));
      })
      .then((profiles) => {
        if (!cancelled) setMemberOptions((current) => ({
          ...current,
          ...Object.fromEntries(profiles.filter((user) => user.name && !user.name.includes("@")).map((user) => [user.id, user.name])),
        }));
      })
      .catch(() => { /* Loaded events still provide member choices if the roster is unavailable. */ });
    return () => { cancelled = true; };
  }, [teamId]);

  useEffect(() => {
    const choices: Record<string, string> = {};
    for (const entry of entries) {
      entry.subjectIds.forEach((id, index) => {
        if (entry.subjectNames[index] !== "en spiller") choices[id] = entry.subjectNames[index];
      });
    }
    if (Object.keys(choices).length) setMemberOptions((current) => ({ ...choices, ...current }));
  }, [entries]);

  useEffect(() => {
    const refreshOnReturn = () => {
      if (document.visibilityState === "visible" && !loading && !pagination.current &&
        lastRefresh.current && Date.now() - lastRefresh.current > freshnessMs) void refresh();
    };
    document.addEventListener("visibilitychange", refreshOnReturn);
    window.addEventListener("focus", refreshOnReturn);
    return () => {
      document.removeEventListener("visibilitychange", refreshOnReturn);
      window.removeEventListener("focus", refreshOnReturn);
    };
  }, [loading, refresh]);

  async function loadMore() {
    if (!cursor || loading || loadingMore) return;
    const current = ++request.current;
    pagination.current = true;
    setLoadingMore(true);
    setError("");
    try {
      const result = await getActivityFeedPage(teamId, { action: action || undefined, memberId: memberId || undefined }, cursor);
      if (request.current !== current) return;
      setEntries((previous) => [...previous, ...result.entries]);
      setCursor(result.next);
    } catch {
      if (current === request.current) setError("Kunne ikke hente ældre aktiviteter. Prøv igen.");
    } finally {
      if (current === request.current) setLoadingMore(false);
    }
  }

  return (
    <section className="activity-log" aria-busy={loading || loadingMore}>
      <h1 className="app-title">Historik</h1>
      <div className="activity-log__filters">
        <div>
          <label htmlFor={`${filterId}-action`}>Aktivitet</label>
          <select id={`${filterId}-action`} value={action} onChange={(event) => setAction(event.target.value as ActivityAction | "")}>
            <option value="">Alle aktiviteter</option>
            {Object.entries(activityLabels).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
          </select>
        </div>
        <div>
          <label htmlFor={`${filterId}-member`}>Medlem</label>
          <select id={`${filterId}-member`} value={memberId} onChange={(event) => setMemberId(event.target.value)}>
            <option value="">Alle medlemmer</option>
            {Object.entries(memberOptions).sort((a, b) => a[1].localeCompare(b[1], "da")).map(([id, name]) =>
              <option key={id} value={id}>{name}</option>)}
          </select>
        </div>
        <button type="button" onClick={() => void refresh()} disabled={loading || loadingMore}>Opdater historik</button>
      </div>
      {loading && <p className="status-note" role="status">Henter historik …</p>}
      {error && <p className="status-error" role="alert">{error}</p>}
      {contextError && <p className="status-error" role="alert">{contextError}</p>}
      {!loading && !error && !entries.length && <p className="status-note">Ingen aktiviteter fundet.</p>}
      <ol className="activity-log__entries">
        {entries.map((entry) => (
          <li key={entry.id} className="activity-log__entry">
            <div className="activity-log__entry-header">
              <strong>{activityLabels[entry.action] ?? "Aktivitet registreret"}</strong>
              <time dateTime={entry.createdAt} title={new Date(entry.createdAt).toLocaleString("da-DK")}>
                {formatRelativeTime(entry.createdAt)}
              </time>
            </div>
            <ActivityDetails entry={entry} />
            <p className="activity-log__actor">{entry.actorName}</p>
            {onOpenMember && entry.linkMemberId && activeMembers.has(entry.linkMemberId) && (
              <button type="button" className="activity-log__link" onClick={() => {
                setContextError("");
                void onOpenMember(entry.linkMemberId!, entry.subjectNames[0]).catch(() =>
                  setContextError("Medlemsprofilen kunne ikke åbnes."));
              }}>Åbn medlemsprofil</button>
            )}
          </li>
        ))}
      </ol>
      {cursor && <button type="button" onClick={() => void loadMore()} disabled={loading || loadingMore}>
        {loadingMore ? "Henter …" : "Vis ældre aktiviteter"}
      </button>}
    </section>
  );
}

function ActivityDetails({ entry }: { entry: ActivityFeedEntry }) {
  const details = describeActivity(entry);
  return details ? <p>{details}</p> : null;
}
