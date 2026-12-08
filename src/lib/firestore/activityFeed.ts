import { collection, documentId, getDocsFromServer, limit, orderBy, query, startAfter, where } from "firebase/firestore";
import type { DocumentData, QueryDocumentSnapshot, QueryConstraint, Timestamp } from "firebase/firestore";
import type { ActivityFeedEntry } from "../../types/domain";
import type { ActivityAction } from "../../../functions/src/activity-contract";
import { db } from "../firebase";

export type FeedCursor = QueryDocumentSnapshot<DocumentData>;

export async function getActivityFeedPage(
  teamId: string,
  filters: { action?: ActivityAction; memberId?: string },
  cursor?: FeedCursor,
) {
  const pageSize = 50;
  const constraints: QueryConstraint[] = [];
  if (filters.action) constraints.push(where("action", "==", filters.action));
  if (filters.memberId) constraints.push(where("memberIds", "array-contains", filters.memberId));
  constraints.push(orderBy("createdAt", "desc"), orderBy(documentId(), "desc"));
  if (cursor) constraints.push(startAfter(cursor));
  constraints.push(limit(pageSize + 1));
  const result = await getDocsFromServer(query(collection(db, "teams", teamId, "activityFeed"), ...constraints));
  const visible = result.docs.slice(0, pageSize);
  return {
    entries: visible.map((document): ActivityFeedEntry => {
      const row = document.data() as Omit<ActivityFeedEntry, "id" | "createdAt"> & { createdAt: Timestamp };
      return { ...row, id: document.id, createdAt: row.createdAt.toDate().toISOString() };
    }),
    next: result.size > pageSize ? visible[pageSize - 1] : undefined,
  };
}
