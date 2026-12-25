import { prepareRssHtml } from "../utils/mail-html";
import { Context } from "hono";
import { EmailParser } from "../utils/email-parser";
import { Env, FeedConfig, FeedMetadata } from "../types";

// Interface for ForwardEmail.net webhook payload
interface ForwardEmailPayload {
  recipients?: string[];
  from?: {
    value?: Array<{ address?: string; name?: string }>;
    text?: string;
    html?: string;
  };
  subject?: string;
  text?: string;
  html?: string;
  date?: string;
  messageId?: string;
  headerLines?: Array<{ key: string; line: string }>;
  headers?: string;
  raw?: string;
  attachments?: Array<any>;
}

function normalizeEmail(value: string): string {
  return value.trim().toLowerCase();
}

// Only trust the first ARC set prepended by the IP-verified forwarder.
// Older ARC sets and sender-supplied Authentication-Results are not authoritative.
function passesForwarderDmarc(payload: ForwardEmailPayload, domain: string) {
  const lines =
    payload.headerLines?.map((h) => h.line) ??
    payload.headers?.replace(/\r?\n[ \t]+/g, " ").split(/\r?\n/) ??
    [];
  if (
    !/^arc-seal:/i.test(lines[0] || "") ||
    !/^arc-message-signature:/i.test(lines[1] || "")
  )
    return false;
  const result = (lines[2] || "").toLowerCase();
  if (
    !/^arc-authentication-results:\s*i=\d+;\s*mx[12]\.forwardemail\.net;/.test(
      result,
    )
  ) {
    return false;
  }
  const dmarc = result.split(";").find((part) => /^\s*dmarc=/.test(part));
  if (!dmarc || !/^\s*dmarc=pass\b/.test(dmarc)) return false;
  // header.from can be the organizational domain for a subdomain sender.
  const exact = dmarc.match(/\sheader\.d=([^\s;]+)/)?.[1];
  return (exact ?? dmarc.match(/\sheader\.from=([^\s;]+)/)?.[1]) === domain;
}

function senderMatchesAllowlist(
  sender: string,
  allowedSender: string,
): boolean {
  const normalizedSender = normalizeEmail(sender);
  const normalizedAllowed = normalizeEmail(allowedSender);

  if (!normalizedAllowed) {
    return false;
  }

  if (normalizedAllowed.includes("@") && !normalizedAllowed.startsWith("@")) {
    return normalizedSender === normalizedAllowed;
  }

  const senderDomain = normalizedSender.split("@")[1] || "";
  const normalizedDomain = normalizedAllowed.startsWith("@")
    ? normalizedAllowed.slice(1)
    : normalizedAllowed;
  return senderDomain === normalizedDomain;
}

/**
 * Handle incoming emails from ForwardEmail.net webhook
 */
export async function handle(c: Context): Promise<Response> {
  try {
    // Type assertion for environment variables
    const env = c.env as unknown as Env;

    // Parse the incoming JSON payload
    const payload: ForwardEmailPayload = await c.req.json();

    // Extract feed ID from email address (e.g., apple.mountain.42@domain.com -> apple.mountain.42)
    const toAddress = payload.recipients?.[0] || "";
    const feedId = EmailParser.extractFeedId(toAddress);

    if (
      !feedId ||
      toAddress.toLowerCase() !== `${feedId}@${env.DOMAIN}`.toLowerCase()
    ) {
      return new Response("Invalid email address format", { status: 400 });
    }

    // Check if the feed exists by looking up the feed configuration
    const feedConfigKey = `feed:${feedId}:config`;
    const feedConfig = (await env.EMAIL_STORAGE.get(
      feedConfigKey,
      "json",
    )) as FeedConfig | null;

    if (!feedConfig) {
      return new Response("Feed does not exist", { status: 404 });
    }

    const allowedSenders = (feedConfig.allowed_senders || [])
      .map(normalizeEmail)
      .filter(Boolean);
    const addresses = payload.from?.value || [];
    const sender = normalizeEmail(addresses[0]?.address || "");
    const matches = allowedSenders.some((allowed) =>
      senderMatchesAllowlist(sender, allowed),
    );
    const review = feedConfig.review_unmatched === true && !matches;
    if (
      addresses.length !== 1 ||
      !/^[^@\s<>]+@[^@\s<>]+$/.test(sender) ||
      (allowedSenders.length > 0 && !matches && !review)
    ) {
      return new Response("Sender not allowed for this feed", { status: 403 });
    }

    // Parse the email using our simplified parser
    const emailData = EmailParser.parseForwardEmailPayload(payload);

    if (review || !passesForwarderDmarc(payload, sender.split("@")[1])) {
      emailData.rssVisibility = "hidden";
    } else {
      prepareRssHtml(emailData);
    }

    // Generate a unique key for this email in KV storage
    const emailKey = `feed:${feedId}:${Date.now()}`;

    // Store the email data in KV
    await env.EMAIL_STORAGE.put(emailKey, JSON.stringify(emailData));

    // Get existing feed metadata
    const feedMetadataKey = `feed:${feedId}:metadata`;
    const feedMetadata = ((await env.EMAIL_STORAGE.get(
      feedMetadataKey,
      "json",
    )) || { emails: [] }) as FeedMetadata;

    // Add this email to the feed metadata
    feedMetadata.emails.unshift({
      key: emailKey,
      subject: emailData.subject,
      receivedAt: emailData.receivedAt,
    });

    // Store updated feed metadata
    await env.EMAIL_STORAGE.put(feedMetadataKey, JSON.stringify(feedMetadata));

    return new Response("Email processed successfully", { status: 200 });
  } catch (error) {
    console.error("Error processing email");
    return new Response("Error processing email", { status: 500 });
  }
}
