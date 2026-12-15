export const ALLOWED_EMAILS = ["sashikiwa@gmail.com", "panupong.bb27115@gmail.com"];

// UI-only helper (actual permission enforced by firestore.rules)
export function isAdmin(user) {
  const email = user && user.email ? user.email : null;
  return !!email && ALLOWED_EMAILS.includes(email);
}

export function isAdminEmail(email) {
  return !!email && ALLOWED_EMAILS.includes(email);
}
