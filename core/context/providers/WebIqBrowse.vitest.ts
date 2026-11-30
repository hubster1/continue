import { describe, expect, test, vi } from "vitest";
import type { FetchFunction } from "../..";
import { fetchWebIqBrowseContent } from "./WebIqBrowse";

const config = {
  provider: "microsoft-web-iq" as const,
  endpoint: "https://api.microsoft.ai/v3/auto",
  apiKey: "secret-key",
};

const okBody = {
  url: "https://learn.microsoft.com/page",
  title: "Page title",
  content: "Relevant passage",
  crawledAt: "2026-11-24T00:39:00Z",
  isAdult: false,
  traceId: "trace-1",
};

function response(status: number, body: unknown, statusText = "") {
  return {
    ok: status >= 200 && status < 300,
    status,
    statusText,
    json: async () => body,
  };
}

function mockFetch(...responses: ReturnType<typeof response>[]) {
  const fetchMock = vi.fn();
  responses.forEach((r) => fetchMock.mockResolvedValueOnce(r));
  return fetchMock;
}

function run(
  fetchMock: ReturnType<typeof vi.fn>,
  overrides: Partial<Parameters<typeof fetchWebIqBrowseContent>[0]> = {},
) {
  return fetchWebIqBrowseContent({
    url: "https://learn.microsoft.com/page",
    query: "how to configure",
    config,
    fetch: fetchMock as unknown as FetchFunction,
    sleep: async () => {},
    ...overrides,
  });
}

describe("request", () => {
  test("sends a passage request to the endpoint derived from the Web.IQ endpoint", async () => {
    const fetchMock = mockFetch(response(200, okBody));

    const result = await run(fetchMock);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [endpoint, init] = fetchMock.mock.calls[0];
    expect(endpoint).toBe("https://api.microsoft.ai/v3/browse");
    expect(init.method).toBe("POST");
    expect(init.headers).toEqual({
      "Content-Type": "application/json",
      "x-apikey": "secret-key",
    });
    expect(JSON.parse(init.body)).toEqual({
      url: "https://learn.microsoft.com/page",
      query: "how to configure",
      contentFormat: "passage",
      maxLength: 20000,
      liveCrawl: "fallback",
      language: "en",
      region: "US",
    });
    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({
      name: "Page title",
      description: "https://learn.microsoft.com/page",
      uri: { type: "url", value: "https://learn.microsoft.com/page" },
    });
    expect(result[0].content).toContain("Relevant passage");
    expect(result[0].content).toContain('query "how to configure"');
    expect(result[0].content).toContain("not the full page");
    expect(result[0].content).toContain("crawled 2026-11-24T00:39:00Z");
  });

  test("uses configured browse settings and omits a blank query for full documents", async () => {
    const fetchMock = mockFetch(response(200, okBody));

    const result = await run(fetchMock, {
      query: "  ",
      config: {
        ...config,
        language: "fi",
        region: "FI",
        browse: {
          endpoint: "https://custom.example.com/browse",
          contentFormat: "markdown",
          maxLength: 50000,
          liveCrawl: "none",
          renderDynamicPages: true,
        },
      },
    });

    const [endpoint, init] = fetchMock.mock.calls[0];
    expect(endpoint).toBe("https://custom.example.com/browse");
    expect(JSON.parse(init.body)).toEqual({
      url: "https://learn.microsoft.com/page",
      contentFormat: "markdown",
      maxLength: 50000,
      liveCrawl: "none",
      language: "fi",
      region: "FI",
      renderDynamicPages: true,
    });
    expect(result[0].content).toBe("Relevant passage");
  });

  test("requires a query for passages without calling Web.IQ", async () => {
    const fetchMock = mockFetch();

    await expect(run(fetchMock, { query: undefined })).rejects.toThrow(
      "`query` is required",
    );
    await expect(run(fetchMock, { query: "   " })).rejects.toThrow(
      "`query` is required",
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });

  test("truncates long queries to the Web.IQ limit", async () => {
    const fetchMock = mockFetch(response(200, okBody));

    await run(fetchMock, { query: "a".repeat(2000) });

    expect(JSON.parse(fetchMock.mock.calls[0][1].body).query).toHaveLength(
      1000,
    );
  });

  test("reports the canonical URL returned by Web.IQ", async () => {
    const fetchMock = mockFetch(
      response(200, { ...okBody, url: "https://www.example.com/" }),
    );

    const [item] = await run(fetchMock, { url: "https://example.com" });

    expect(JSON.parse(fetchMock.mock.calls[0][1].body).url).toBe(
      "https://example.com/",
    );
    expect(item.description).toBe("https://www.example.com/");
    expect(item.uri?.value).toBe("https://www.example.com/");
  });

  test("only contacts the Web.IQ endpoint, never the requested site", async () => {
    const fetchMock = mockFetch(response(200, okBody));

    await run(fetchMock, { url: "https://docs.example.org/guide" });

    const hosts = fetchMock.mock.calls.map(([url]) => new URL(url).host);
    expect(hosts).toEqual(["api.microsoft.ai"]);
  });
});

describe("URLs that must not be sent", () => {
  test.each([
    "http://localhost:3000/",
    "http://127.0.0.1/",
    "http://10.1.2.3/",
    "http://192.168.0.5/page",
    "http://172.16.5.5/",
    "http://169.254.169.254/latest/meta-data",
    "http://100.64.0.1/",
    "http://[::1]/",
    "http://[fd00::1]/",
    "http://intranet/",
    "http://printer.local/",
    "http://svc.internal/x",
    "ftp://example.com/file",
    "https://user:pass@example.com/",
    "not a url",
  ])("rejects %s without calling Web.IQ", async (url) => {
    const fetchMock = mockFetch();

    await expect(run(fetchMock, { url })).rejects.toThrow();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  test.each([
    "https://example.com/",
    "http://172.32.0.1/",
    "http://100.63.0.1/",
    "https://8.8.8.8/",
  ])("allows %s", async (url) => {
    const fetchMock = mockFetch(response(200, okBody));

    await run(fetchMock, { url });

    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe("pending live crawls", () => {
  test("retries with the returned URL after the advised delay", async () => {
    const sleep = vi.fn(async () => {});
    const fetchMock = mockFetch(
      response(202, {
        url: "https://www.example.com/",
        retryAfter: new Date(Date.now() + 3000).toISOString(),
      }),
      response(200, okBody),
    );

    const result = await run(fetchMock, {
      url: "https://example.com/",
      sleep,
    });

    expect(result).toHaveLength(1);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(JSON.parse(fetchMock.mock.calls[1][1].body).url).toBe(
      "https://www.example.com/",
    );
    expect(sleep).toHaveBeenCalledTimes(1);
    const [delay] = sleep.mock.calls[0] as unknown as [number];
    expect(delay).toBeGreaterThanOrEqual(1000);
    expect(delay).toBeLessThanOrEqual(8000);
  });

  test("gives up after repeated pending responses", async () => {
    const sleep = vi.fn(async () => {});
    const fetchMock = mockFetch(
      ...Array.from({ length: 4 }, () => response(202, {})),
    );

    await expect(run(fetchMock, { sleep })).rejects.toThrow("still crawling");
    expect(fetchMock).toHaveBeenCalledTimes(4);
    expect(sleep).toHaveBeenCalledTimes(3);
  });
});

describe("failures", () => {
  test("explains passage-only keys and never echoes the API key", async () => {
    const fetchMock = mockFetch(
      response(403, {
        errorCode: "AuthContentFormatForbidden",
        userMessage:
          "This application only has access to passages. Use contentFormat 'passage'.",
        traceId: "trace-9",
      }),
    );

    const error = await run(fetchMock, {
      config: { ...config, browse: { contentFormat: "markdown" } },
    }).catch((e: Error) => e);

    expect(error).toBeInstanceOf(Error);
    const message = (error as Error).message;
    expect(message).toContain("HTTP 403 AuthContentFormatForbidden");
    expect(message).toContain("passage access");
    expect(message).toContain("Trace ID: trace-9");
    expect(message).not.toContain("secret-key");
    expect(message).not.toContain("..");
  });

  test("suggests a live crawl when the page is not indexed", async () => {
    const notFound = response(404, { errorCode: "DocNotFound" });

    const withoutCrawl = await run(mockFetch(notFound), {
      config: { ...config, browse: { liveCrawl: "none" } },
    }).catch((e: Error) => e);
    const withCrawl = await run(mockFetch(notFound)).catch((e: Error) => e);

    expect((withoutCrawl as Error).message).toContain("liveCrawl to fallback");
    expect((withCrawl as Error).message).toContain("could not find the page");
  });

  test("reports authentication, rate limit and non-JSON failures", async () => {
    const unauthorized = await run(
      mockFetch(response(401, { errorCode: "AuthInvalidApiKey" })),
    ).catch((e: Error) => e);
    const limited = await run(
      mockFetch(
        response(429, {
          errorCode: "TooManyOnDemandCrawls",
          retryAfter: "2026-11-30T10:00:00Z",
        }),
      ),
    ).catch((e: Error) => e);
    const gateway = await run(
      mockFetch({
        ok: false,
        status: 502,
        statusText: "Bad Gateway",
        json: async () => {
          throw new Error("not json");
        },
      } as ReturnType<typeof response>),
    ).catch((e: Error) => e);

    expect((unauthorized as Error).message).toContain("Check webSearch.apiKey");
    expect((limited as Error).message).toContain(
      "Retry after 2026-11-30T10:00:00Z",
    );
    expect((gateway as Error).message).toContain("HTTP 502 Bad Gateway");
  });

  test("rejects invalid and empty success responses", async () => {
    await expect(
      run(mockFetch(response(200, { title: "No content" }))),
    ).rejects.toThrow("invalid response shape");
    await expect(
      run(mockFetch(response(200, { ...okBody, content: "   " }))),
    ).rejects.toThrow("returned no content");
  });
});
