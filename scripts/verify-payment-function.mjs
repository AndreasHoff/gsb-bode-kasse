const url =
  process.env.PAYMENT_FUNCTION_URL ??
  "https://us-central1-gsb-bode-kasse.cloudfunctions.net/registerTeamPayment";

const response = await fetch(url, {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({ data: {} }),
  signal: AbortSignal.timeout(10_000),
});
const body = await response.json();

if (response.status !== 401 || body?.error?.status !== "UNAUTHENTICATED") {
  console.error(
    `Payment function check failed: expected 401 UNAUTHENTICATED, received ${response.status}.`,
  );
  process.exit(1);
}

console.log("Payment function is active.");
