import type { EmailData } from "../types";

export function hiddenFromRss(email: EmailData): boolean {
  if (email.rssVisibility) return email.rssVisibility === "hidden";
  const headers = email.headers ?? {};
  return (
    /^yes\b/i.test(headers["x-spam-flag"] ?? "") ||
    /^yes\b/i.test(headers["x-spam-status"] ?? "") ||
    /^\s*(?:\[spam\]|\*{3,}\s*spam\s*\*{3,})/i.test(email.subject)
  );
}
