import { getDocs, getDoc, doc, setDoc, query, where, collection, orderBy } from "firebase/firestore";
import type { WriteBatch } from "firebase/firestore";
import { db } from "../firebase";
import type { Notification } from "../../types/domain";

/**
 * Reference to a team's notifications subcollection for a specific user.
 */
function userNotificationsCol(teamId: string, userId: string) {
  return collection(db, "teams", teamId, "users", userId, "notifications");
}

/**
 * Reference to a specific notification document.
 */
function notificationDoc(teamId: string, userId: string, notificationId: string) {
  return doc(db, "teams", teamId, "users", userId, "notifications", notificationId);
}

/**
 * Gets all unread notifications for a user in a team.
 * Sorted by most recent first.
 */
export async function getUnreadNotifications(
  teamId: string,
  userId: string,
): Promise<Notification[]> {
  const q = query(
    userNotificationsCol(teamId, userId),
    where("read", "==", false),
    orderBy("createdAt", "desc"),
  );
  const snap = await getDocs(q);
  return snap.docs.map((d) => d.data() as Notification).filter((notification) => !notification.deletedAt);
}

/**
 * Gets all notifications for a user in a team (read and unread).
 * Sorted by most recent first.
 */
export async function getAllNotifications(
  teamId: string,
  userId: string,
): Promise<Notification[]> {
  const q = query(
    userNotificationsCol(teamId, userId),
    orderBy("createdAt", "desc"),
  );
  const snap = await getDocs(q);
  return snap.docs.map((d) => d.data() as Notification).filter((notification) => !notification.deletedAt);
}

/** Stage the private notification alongside the review and its activity record. */
export function stagePaymentReviewNotification(
  batch: WriteBatch,
  teamId: string,
  userId: string,
  paymentId: string,
  reviewId: string,
  type: Notification["type"],
  createdAt: string,
): void {
  const ref = notificationDoc(teamId, userId, reviewId);
  const notification: Notification = {
    id: reviewId,
    userId,
    teamId,
    type,
    paymentId,
    message: type === "payment.approved" ? "Din betaling er godkendt ✓" : "Din betaling blev afvist. Prøv igen →",
    read: false,
    createdAt,
  };
  batch.set(ref, notification);
}

/**
 * Marks a notification as read.
 */
export async function markNotificationAsRead(
  teamId: string,
  userId: string,
  notificationId: string,
): Promise<Notification> {
  const docRef = notificationDoc(teamId, userId, notificationId);
  const snap = await getDoc(docRef);
  if (!snap.exists()) {
    throw new Error(`Notification ${notificationId} not found`);
  }

  const notification = snap.data() as Notification;
  const updated: Notification = { ...notification, read: true };
  await setDoc(docRef, updated);
  return updated;
}

/**
 * Deletes a notification.
 */
export async function deleteNotification(
  teamId: string,
  userId: string,
  notificationId: string,
): Promise<void> {
  const docRef = notificationDoc(teamId, userId, notificationId);
  await setDoc(docRef, { deletedAt: new Date().toISOString() }, { merge: true });
}
