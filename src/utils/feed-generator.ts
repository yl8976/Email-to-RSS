import { safeMailHtml } from "./mail-html";
import { Feed } from 'feed';
import { FeedConfig, EmailData } from '../types';

export const welcomeMessage = 'Your feed is ready. You can subscribe now. Newsletters will appear here as they arrive.';

/**
 * Generate an RSS feed from a list of emails
 */
export function generateRssFeed(
  feedConfig: FeedConfig, 
  emails: (EmailData & { articlePath: string })[],
  baseUrl: string,
  image?: string,
): string {
  // Create a new feed
  const feed = new Feed({
    title: feedConfig.title,
    image,
    description: feedConfig.description || '',
    id: feedConfig.feed_url,
    link: feedConfig.site_url,
    language: feedConfig.language,
    updated: new Date(),
    generator: 'Email-to-RSS',
    copyright: `Copyright © ${new Date().getFullYear()} ${feedConfig.title}`,
    feedLinks: {
      rss: feedConfig.feed_url
    },
    author: feedConfig.author ? {
      name: feedConfig.author,
      email: `noreply@${new URL(feedConfig.site_url).hostname}`
    } : undefined
  });

  // Give readers a stable first item without storing mail or sharing the subscription URL.
  if (emails.length === 0) {
    const link = `${baseUrl}/welcome#${feedConfig.created_at}`;
    feed.addItem({
      title: `Welcome to ${feedConfig.title}`,
      id: link,
      link,
      date: new Date(feedConfig.created_at),
      description: welcomeMessage,
      content: welcomeMessage,
    });
  }

  // Add each email as a feed item
  for (const email of emails) {
    const date = new Date(email.receivedAt);
    const uniqueId = `${email.receivedAt}-${Buffer.from(email.subject).toString('base64').substring(0, 10)}`;
    
    const content = email.rssHtmlV1 ?? safeMailHtml(email.content, "rss");
    feed.addItem({
      title: email.subject,
      id: uniqueId,
      link: baseUrl + email.articlePath,
      description: content,
      content,
      author: [
        {
          name: email.from,
        },
      ],
      date: date,
    });
  }

  // Return the RSS feed as XML
  // Some newsletters contain control characters forbidden by XML 1.0.
  return feed.rss2().replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, '');
} 