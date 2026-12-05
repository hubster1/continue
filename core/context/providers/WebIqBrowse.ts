import type { WebSearchConfig } from "@continuedev/config-yaml";
import type { ContextItem, FetchFunction } from "../..";

type WebIqConfig = Extract<WebSearchConfig, { provider: "microsoft-web-iq" }>;

const DEFAULT_BROWSE_PATH = "/v3/browse";
// Matches the character limit that fetch_url_content applies to direct fetches
const DEFAULT_MAX_LENGTH = 20000;
const MAX_QUERY_LENGTH = 1000;
const MAX_PENDING_RETRIES = 3;
const MIN_RETRY_DELAY_MS = 1000;
const MAX_RETRY_DELAY_MS = 8000;
const NON_PUBLIC_SUFFIXES = [
  ".localhost",
  ".local",
  ".internal",
  ".lan",
  ".localdomain",
  ".home.arpa",
];

const DEFAULT_MISSING_QUERY_HINT =
  "Call fetch_url_content again with a `query` describing the information you need from the page.";

export interface WebIqBrowseParams {
  url: string;
  query?: string;
  config: WebIqConfig;
  fetch: FetchFunction;
  /** Advice appended to the error raised when passage mode has no query */
  missingQueryHint?: string;
  sleep?: (ms: number) => Promise<void>;
}

function isNonPublicHost(rawHostname: string): boolean {
  const host = rawHostname.toLowerCase().replace(/^\[|\]$/g, "");
  const name = host.replace(/\.$/, "");

  if (
    name === "localhost" ||
    NON_PUBLIC_SUFFIXES.some((s) => name.endsWith(s))
  ) {
    return true;
  }
  if (host.includes(":")) {
    // IPv6 loopback, unspecified, unique local, link-local and IPv4-mapped
    return (
      host === "::1" ||
      host === "::" ||
      /^f[cd]/.test(host) ||
      /^fe[89ab]/.test(host) ||
      host.startsWith("::ffff:")
    );
  }
  const ipv4 = name.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.\d{1,3}$/);
  if (ipv4) {
    const [a, b] = [Number(ipv4[1]), Number(ipv4[2])];
    return (
      a === 0 ||
      a === 10 ||
      a === 127 ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168)
    );
  }
  // Single-label names such as "intranet" only resolve on private networks
  return !name.includes(".");
}

function parseBrowseUrl(rawUrl: string): URL {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error(`"${rawUrl}" is not a valid URL.`);
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error("Web.IQ Browse supports only http and https URLs.");
  }
  if (parsed.username || parsed.password) {
    throw new Error("URLs that contain credentials are not sent to Web.IQ.");
  }
  if (isNonPublicHost(parsed.hostname)) {
    throw new Error(
      `Web.IQ Browse cannot read local or private network URLs, and Continue does not send them to Web.IQ (${parsed.hostname}).`,
    );
  }
  return parsed;
}

function httpUrlOr(value: unknown, fallback: string): string {
  if (typeof value === "string") {
    try {
      const url = new URL(value);
      if (url.protocol === "http:" || url.protocol === "https:") {
        return url.href;
      }
    } catch {
      // Use the fallback
    }
  }
  return fallback;
}

// Web.IQ sends an ISO 8601 timestamp for Browse and a "60s" duration elsewhere
function retryDelayMs(retryAfter: unknown): number {
  let delay = MIN_RETRY_DELAY_MS;
  if (typeof retryAfter === "string") {
    const seconds = /^(\d+)s$/.exec(retryAfter.trim());
    const target = seconds
      ? Number(seconds[1]) * 1000
      : Date.parse(retryAfter) - Date.now();
    if (Number.isFinite(target)) {
      delay = target;
    }
  }
  return Math.min(Math.max(delay, MIN_RETRY_DELAY_MS), MAX_RETRY_DELAY_MS);
}

async function readJson(resp: any): Promise<any> {
  try {
    return await resp.json();
  } catch {
    return undefined;
  }
}

function failureHint(
  status: number,
  code: string | undefined,
  liveCrawl: string,
): string | undefined {
  if (status === 401) {
    return "Check webSearch.apiKey.";
  }
  if (code === "AuthContentFormatForbidden") {
    return "This key only has passage access. Set webSearch.browse.contentFormat to passage, or request full document access from Web.IQ support.";
  }
  if (status === 404) {
    return liveCrawl === "none"
      ? "The page is not in the Web.IQ index. Set webSearch.browse.liveCrawl to fallback to allow a live crawl."
      : "Web.IQ could not find the page.";
  }
  if (status === 429 || status === 430) {
    return "A Web.IQ rate or live-crawl limit was reached. Try again later.";
  }
  if (status === 403) {
    return "Web.IQ cannot return this page because it is filtered or the publisher does not allow it.";
  }
  if (status >= 500) {
    return "Web.IQ could not produce content for this page. Try again later.";
  }
  return undefined;
}

async function browseFailure(
  resp: any,
  url: string,
  liveCrawl: string,
): Promise<Error> {
  const body = await readJson(resp);
  const text = (name: string): string | undefined =>
    typeof body?.[name] === "string" && body[name] ? body[name] : undefined;

  const code = text("errorCode");
  const summary = [
    `HTTP ${resp.status}`,
    code,
    text("userMessage") ?? resp.statusText,
  ]
    .filter(Boolean)
    .join(" ");
  const retryAfter = text("retryAfter");
  const traceId = text("traceId");

  return new Error(
    [
      `Web.IQ Browse could not read ${url}: ${summary.replace(/\.$/, "")}.`,
      failureHint(resp.status, code, liveCrawl),
      retryAfter ? `Retry after ${retryAfter}.` : undefined,
      traceId ? `Trace ID: ${traceId}` : undefined,
    ]
      .filter(Boolean)
      .join(" "),
  );
}

function toContextItem(
  data: any,
  requestUrl: string,
  passageQuery: string | undefined,
): ContextItem {
  if (!data || typeof data !== "object" || typeof data.content !== "string") {
    throw new Error(
      "Failed to parse Microsoft Web.IQ Browse result: invalid response shape",
    );
  }
  if (!data.content.trim()) {
    throw new Error(`Web.IQ Browse returned no content for ${requestUrl}.`);
  }

  const sourceUrl = httpUrlOr(data.url, requestUrl);
  const title =
    typeof data.title === "string" && data.title.trim()
      ? data.title.trim()
      : sourceUrl;
  const crawled =
    typeof data.crawledAt === "string" ? `, crawled ${data.crawledAt}` : "";

  return {
    name: title,
    description: sourceUrl,
    content: passageQuery
      ? `${data.content}\n\n[Web.IQ excerpts for the query "${passageQuery}", not the full page. Source: ${sourceUrl}${crawled}]`
      : data.content,
    uri: { type: "url", value: sourceUrl },
  };
}

/**
 * Reads a URL through Microsoft Web.IQ Browse. Web.IQ fetches the page, so the
 * target site is never contacted from this machine, and there is no fallback
 * to a direct request.
 */
export async function fetchWebIqBrowseContent({
  url,
  query,
  config,
  fetch,
  missingQueryHint = DEFAULT_MISSING_QUERY_HINT,
  sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
}: WebIqBrowseParams): Promise<ContextItem[]> {
  const browse = config.browse ?? {};
  const parsedUrl = parseBrowseUrl(url);
  const contentFormat = browse.contentFormat ?? "passage";
  const trimmedQuery = query?.trim().slice(0, MAX_QUERY_LENGTH);

  if (contentFormat === "passage" && !trimmedQuery) {
    throw new Error(
      `A \`query\` is required because Web.IQ Browse returns excerpts of the page. ${missingQueryHint}`,
    );
  }

  const endpoint =
    browse.endpoint ?? new URL(DEFAULT_BROWSE_PATH, config.endpoint).toString();
  const liveCrawl = browse.liveCrawl ?? "fallback";
  let requestUrl = parsedUrl.href;

  for (let attempt = 0; ; attempt++) {
    const resp = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-apikey": config.apiKey,
      },
      body: JSON.stringify({
        url: requestUrl,
        ...(trimmedQuery ? { query: trimmedQuery } : {}),
        contentFormat,
        maxLength: browse.maxLength ?? DEFAULT_MAX_LENGTH,
        liveCrawl,
        language: config.language ?? "en",
        region: config.region ?? "US",
        ...(browse.renderDynamicPages === undefined
          ? {}
          : { renderDynamicPages: browse.renderDynamicPages }),
      }),
    });

    if (resp.status === 202) {
      const pending = await readJson(resp);
      if (attempt >= MAX_PENDING_RETRIES) {
        throw new Error(
          `Web.IQ is still crawling ${requestUrl}. Try again in a moment.`,
        );
      }
      requestUrl = httpUrlOr(pending?.url, requestUrl);
      await sleep(retryDelayMs(pending?.retryAfter));
      continue;
    }

    if (!resp.ok) {
      throw await browseFailure(resp, requestUrl, liveCrawl);
    }

    return [
      toContextItem(
        await readJson(resp),
        requestUrl,
        contentFormat === "passage" ? trimmedQuery : undefined,
      ),
    ];
  }
}
