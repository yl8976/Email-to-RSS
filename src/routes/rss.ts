import { articlePath } from './article';
import { iconPath } from "./icons";
import { hiddenFromRss } from "../utils/spam";
import { Context } from 'hono';
import { Env, FeedConfig, FeedMetadata, EmailData } from '../types';
import { generateRssFeed } from '../utils/feed-generator';

/**
 * Generates an RSS feed for a specific feed ID
 */
export async function handle(c: Context): Promise<Response> {
  try {
    // Type assertion for environment variables
    const env = c.env as unknown as Env;
    
    // Extract the feed ID from the route params
    const feedId = c.req.param('feedId');
    
    if (!feedId) {
      return new Response('Feed ID is required', { status: 400 });
    }
    
    // Get the KV namespace
    const emailStorage = env.EMAIL_STORAGE;
    
    const config = await emailStorage.get(`feed:${feedId}:config`, 'json') as FeedConfig | null;
    const token = c.req.query('token');
    if (!config?.rss_token || token !== config.rss_token) {
      return c.text('Feed not found', 404);
    }
    const feedConfig = {
      ...config,
      feed_url: `https://${env.DOMAIN}/rss/${feedId}?token=${encodeURIComponent(token)}`,
    };

    // Check if the feed exists
    const feedMetadataKey = `feed:${feedId}:metadata`;
    const feedMetadata = await emailStorage.get(feedMetadataKey, 'json') as FeedMetadata | null;
    
    if (!feedMetadata) {
      return new Response('Feed not found', { status: 404 });
    }
    
    // Bound KV reads while filling up to 20 visible items.
    const emails = feedMetadata.emails.slice(0, 60);
    const emailsData: (EmailData & { articlePath: string })[] = [];
    
    // Fetch all email content
    for (const email of emails) {
      const emailData = await emailStorage.get(email.key, 'json') as EmailData | null;
      if (emailData && !hiddenFromRss(emailData)) {
        emailsData.push({ ...emailData, articlePath: articlePath(email.key, token) });
        if (emailsData.length === 20) break;
      }
    }
    
    // Generate the RSS feed XML
    const baseUrl = `https://${env.DOMAIN}`;
    const icon = iconPath(env, feedId);
    const rssXml = generateRssFeed(feedConfig, emailsData, baseUrl, icon ? baseUrl + icon : undefined);
    
    // Return the RSS feed with appropriate content type
    return new Response(rssXml, {
      status: 200,
      headers: {
        'Content-Type': 'application/rss+xml',
        'Cache-Control': 'private, no-store',
        'Referrer-Policy': 'no-referrer',
        'X-Content-Type-Options': 'nosniff'
      }
    });
  } catch (error) {
    console.error('Error generating RSS feed');
    return new Response('Internal Server Error', { status: 500 });
  }
} 