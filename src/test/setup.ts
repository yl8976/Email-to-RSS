/// <reference types="node" />
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import { Hono } from "hono";
import { setSignedCookie } from "hono/cookie";

import { beforeAll, beforeEach, afterAll, afterEach } from "vitest";
import { setupServer } from "msw/node";

/**
 * Mock implementation of Cloudflare Workers runtime environment
 * Based on: https://developers.cloudflare.com/workers/testing/
 */

/**
 * Mock KV namespace implementation
 * Simulates Cloudflare Workers KV storage using an in-memory Map
 */
class MockKV {
  private store: Map<string, any> = new Map();

  async get(
    key: string,
    typeOrOptions:
      | "text"
      | "json"
      | "arrayBuffer"
      | "stream"
      | { type: "text" | "json" | "arrayBuffer" | "stream" } = "text",
  ) {
    const type =
      typeof typeOrOptions === "string" ? typeOrOptions : typeOrOptions.type;
    const value = this.store.get(key);
    if (!value) return null;
    return type === "json" ? JSON.parse(value) : value;
  }

  async put(key: string, value: any) {
    this.store.set(
      key,
      typeof value === "string" ? value : JSON.stringify(value),
    );
    return undefined; // Match CF Workers KV behavior
  }

  async delete(key: string) {
    this.store.delete(key);
    return undefined; // Match CF Workers KV behavior
  }

  async list(options?: { prefix?: string; cursor?: string; limit?: number }) {
    const keys = Array.from(this.store.keys())
      .filter((key) => !options?.prefix || key.startsWith(options.prefix))
      .slice(0, options?.limit || undefined)
      .map((name) => ({ name }));

    return {
      keys,
      list_complete: true,
      cursor: "",
    };
  }
}

/**
 * Mock Cache implementation
 * Simulates Cloudflare Workers Cache API using an in-memory Map
 */
class MockCache implements Cache {
  private store: Map<string, Response> = new Map();

  async put(request: RequestInfo, response: Response): Promise<undefined> {
    const key = request instanceof Request ? request.url : request;
    this.store.set(key, response.clone());
    return undefined;
  }

  async match(
    request: RequestInfo,
    options?: CacheQueryOptions,
  ): Promise<Response | undefined> {
    const key = request instanceof Request ? request.url : request;
    const response = this.store.get(key);
    return response?.clone();
  }

  async delete(
    request: RequestInfo,
    options?: CacheQueryOptions,
  ): Promise<boolean> {
    const key = request instanceof Request ? request.url : request;
    return this.store.delete(key);
  }

  // Required Cache interface methods with minimal implementations
  async add(): Promise<void> {
    throw new Error("Not implemented");
  }
  async addAll(): Promise<void> {
    throw new Error("Not implemented");
  }
  async keys(): Promise<Request[]> {
    return [];
  }
}

// Create MSW server for mocking external requests
export const server = setupServer();

// Setup before tests
beforeAll(() => {
  // Setup MSW server
  server.listen({ onUnhandledRequest: "error" });

});

// Do not reuse a cached publisher logo across independent test feeds.
beforeEach(() => {
  // Node 24 supplies Web Crypto and fetch. Only the Workers cache needs a stub.
  Object.defineProperty(globalThis, "caches", {
    configurable: true,
    value: { default: new MockCache(), open: async () => new MockCache() },
  });
});

// Clean up after tests
afterAll(() => {
  server.close();
});

afterEach(() => {
  server.resetHandlers();
});

/**
 * Create a mock environment for testing
 * @returns Mock environment with KV storage and configuration
 */
export const createMockEnv = () => ({
  EMAIL_STORAGE: new MockKV(),
  DOMAIN: "test.example.org",
  SESSION_SECRET: "test-session-secret-only",
  ADMIN_DB: testAdminDB(),
});

export const privateFeedToken = "fixture-private";

// Use the same header order and subdomain fields as Forward Email.
export function forwardedMail(result = "pass", subject = "Newsletter") {
  return {
    rssHtmlV1: "<script>untrustedCache()</script>",
    recipients: ["apple.tree.12@test.example.org"],
    from: { value: [{ address: "editor@mail.example.org" }] },
    subject,
    html: '<p style="font-weight:bold">Hello <a href="https://example.org">read</a></p><img src="https://images.example.org/cover.jpg" alt="Cover"><img src="https://example.org/pixel"><script>bad()</script>',
    headerLines: [
      { key: "arc-seal", line: "ARC-Seal: i=1; d=forwardemail.net" },
      { key: "arc-message-signature", line: "ARC-Message-Signature: i=1" },
      {
        key: "arc-authentication-results",
        line: `ARC-Authentication-Results: i=1; mx1.forwardemail.net;\r\n dmarc=${result} (p=NONE arc=none) header.from=example.org header.d=mail.example.org`,
      },
    ],
  };
}

export function testAdminDB() {
  const db = new DatabaseSync(":memory:");
  db.exec(readFileSync("migrations/0001_admin.sql", "utf8"));
  db.prepare("UPDATE admin_account SET epoch=1, credentials=?").run(
    JSON.stringify([{ id: "YQ", publicKey: "Yg", counter: 0, name: "Phone" }]),
  );
  function prepare(sql: string, args: (number | string | null)[] = []): any {
    return {
      bind: (...values: (number | string | null)[]) => prepare(sql, values),
      first: async () => db.prepare(sql).get(...args) ?? null,
      run: async () => db.prepare(sql).run(...args),
    };
  }
  return {
    prepare,
    batch: async (queries: any[]) => Promise.all(queries.map((q) => q.run())),
  } as unknown as D1Database;
}

export async function testCookie(secret: string) {
  const issuer = new Hono().get("/", async (c) => {
    await setSignedCookie(
      c,
      "__Host-rss-admin",
      "1:" + (Date.now() + 86400000),
      secret,
      { secure: true, path: "/" },
    );
    return c.text("ok");
  });
  return (await issuer.request("/")).headers.get("set-cookie")!.split(";")[0];
}
