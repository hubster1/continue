import * as http from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, test, vi } from "vitest";
import { fetchwithRequestOptions } from "./fetch.js";
import {
  redactBody,
  redactHeaders,
  redactHeaderValue,
  redactText,
} from "./redact.js";

describe("redactHeaders", () => {
  test("masks credential headers and keeps the auth scheme", () => {
    expect(
      redactHeaders({
        Authorization: "Bearer sk-live-123",
        "Proxy-Authorization": "Basic dXNlcjpwYXNz",
        "x-api-key": "key-1",
        "api-key": "key-2",
        "x-apikey": "key-3",
        "Ocp-Apim-Subscription-Key": "key-4",
        Cookie: "session=abc",
      }),
    ).toEqual({
      Authorization: "Bearer [REDACTED]",
      "Proxy-Authorization": "Basic [REDACTED]",
      "x-api-key": "[REDACTED]",
      "api-key": "[REDACTED]",
      "x-apikey": "[REDACTED]",
      "Ocp-Apim-Subscription-Key": "[REDACTED]",
      Cookie: "[REDACTED]",
    });
  });

  test("keeps headers that are useful for debugging", () => {
    const headers = {
      "Content-Type": "application/json",
      Accept: "text/event-stream",
      "Keep-Alive": "timeout=5",
      "x-stainless-lang": "js",
    };

    expect(redactHeaders(headers)).toEqual(headers);
  });

  test("masks set-cookie in response headers", () => {
    expect(redactHeaderValue("set-cookie", "id=1; Path=/")).toBe("[REDACTED]");
    expect(redactHeaderValue("content-length", "12")).toBe("12");
  });
});

describe("redactText", () => {
  test("masks credential query parameters and keeps the rest of the URL", () => {
    expect(
      redactText(
        "https://x.openai.azure.com/v1/chat?api-version=2024-02-01&api-key=abc123&sig=zzz",
      ),
    ).toBe(
      "https://x.openai.azure.com/v1/chat?api-version=2024-02-01&api-key=[REDACTED]&sig=[REDACTED]",
    );
  });

  test("masks the first parameter, encoded names and fragment tokens", () => {
    expect(redactText("https://h.test/p?key=abc&q=hello")).toBe(
      "https://h.test/p?key=[REDACTED]&q=hello",
    );
    expect(redactText("https://h.test/p?api%2Dkey=abc")).toBe(
      "https://h.test/p?api%2Dkey=[REDACTED]",
    );
    expect(redactText("https://h.test/cb#access_token=abc&state=1")).toBe(
      "https://h.test/cb#access_token=[REDACTED]&state=1",
    );
  });

  test("masks user info in URLs, including proxy URLs", () => {
    expect(redactText("http://user:p%40ss@proxy.test:8080")).toBe(
      "http://[REDACTED]@proxy.test:8080",
    );
    expect(redactText("https://host.test/a@b")).toBe("https://host.test/a@b");
  });

  test("masks credentials inside error messages without hiding the cause", () => {
    expect(
      redactText(
        "request to https://x.test/v1?key=abc123 failed, reason: connect ECONNREFUSED 127.0.0.1:443",
      ),
    ).toBe(
      "request to https://x.test/v1?key=[REDACTED] failed, reason: connect ECONNREFUSED 127.0.0.1:443",
    );
  });
});

describe("redactBody", () => {
  test("masks secret-named JSON fields at any depth and keeps the prompt", () => {
    const body = JSON.stringify({
      api_key: "body-key",
      authorization: "Bearer abc",
      messages: [{ role: "user", content: "hello" }],
      max_tokens: 100,
      nested: { password: "p", list: [{ client_secret: "s" }] },
    });

    expect(JSON.parse(redactBody(body))).toEqual({
      api_key: "[REDACTED]",
      authorization: "[REDACTED]",
      messages: [{ role: "user", content: "hello" }],
      max_tokens: 100,
      nested: {
        password: "[REDACTED]",
        list: [{ client_secret: "[REDACTED]" }],
      },
    });
  });

  test("masks credentials in form bodies", () => {
    expect(redactBody("client_secret=abc&grant_type=client_credentials")).toBe(
      "client_secret=[REDACTED]&grant_type=client_credentials",
    );
  });

  test("leaves other bodies unchanged", () => {
    expect(redactBody("plain prompt text")).toBe("plain prompt text");
    expect(redactBody(Buffer.from("raw"))).toBe("raw");
  });
});

describe("VERBOSE_FETCH logging", () => {
  const servers: http.Server[] = [];

  afterEach(() => {
    servers.forEach((server) => server.close());
    servers.length = 0;
    delete process.env.VERBOSE_FETCH;
    vi.restoreAllMocks();
  });

  test("logs masked credentials but still sends the real ones", async () => {
    let received: Record<string, unknown> = {};
    const server = http.createServer((req, res) => {
      received = {
        authorization: req.headers.authorization,
        apiKey: req.headers["x-api-key"],
        url: req.url,
      };
      res.setHeader("Set-Cookie", "session=sess-secret-999; Path=/");
      res.end("ok");
    });
    servers.push(server);
    await new Promise<void>((resolve) =>
      server.listen(0, "127.0.0.1", resolve),
    );
    const { port } = server.address() as AddressInfo;

    process.env.VERBOSE_FETCH = "1";
    const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});

    const resp = await fetchwithRequestOptions(
      `http://127.0.0.1:${port}/v1?key=query-secret-456&api-version=2024-01-01`,
      {
        method: "POST",
        headers: {
          Authorization: "Bearer bearer-secret-123",
          "x-api-key": "header-secret-789",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ api_key: "body-secret-000", prompt: "hello" }),
      },
    );
    expect(await resp.text()).toBe("ok");

    expect(received).toEqual({
      authorization: "Bearer bearer-secret-123",
      apiKey: "header-secret-789",
      url: "/v1?key=query-secret-456&api-version=2024-01-01",
    });

    const output = logSpy.mock.calls.flat().join("\n");
    for (const secret of [
      "bearer-secret-123",
      "header-secret-789",
      "query-secret-456",
      "body-secret-000",
      "sess-secret-999",
    ]) {
      expect(output).not.toContain(secret);
    }
    expect(output).toContain("Bearer [REDACTED]");
    expect(output).toContain("api-version=2024-01-01");
    expect(output).toContain("hello");
  });
});
