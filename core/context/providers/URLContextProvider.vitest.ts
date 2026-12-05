import { beforeEach, describe, expect, test, vi } from "vitest";
import type { ContextProviderExtras } from "../..";

vi.mock("../../util/fetchFavicon", () => ({
  fetchFavicon: vi.fn().mockResolvedValue(undefined),
}));

import { fetchFavicon } from "../../util/fetchFavicon";
import URLContextProvider from "./URLContextProvider";

const PAGE_URL = "https://learn.microsoft.com/page";

const webIq = {
  provider: "microsoft-web-iq" as const,
  endpoint: "https://api.microsoft.ai/v3/auto",
  apiKey: "secret-key",
};

const browseBody = {
  url: PAGE_URL,
  title: "Page title",
  content: "Relevant passage",
  crawledAt: "2026-11-24T00:39:00Z",
};

function extrasFor(
  webSearch: unknown,
  fetchMock: ReturnType<typeof vi.fn>,
  fullInput = "How do I configure this?",
) {
  return {
    config: { webSearch },
    fullInput,
    fetch: fetchMock,
  } as unknown as ContextProviderExtras;
}

const provider = new URLContextProvider({});

beforeEach(() => {
  vi.clearAllMocks();
});

describe("with webSearch.browse", () => {
  test("reads the page through Web.IQ with the message as the passage query", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => browseBody,
    });

    const items = await provider.getContextItems(
      PAGE_URL,
      extrasFor({ ...webIq, browse: {} }, fetchMock),
    );

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [endpoint, init] = fetchMock.mock.calls[0];
    expect(endpoint).toBe("https://api.microsoft.ai/v3/browse");
    expect(JSON.parse(init.body)).toMatchObject({
      url: PAGE_URL,
      query: "How do I configure this?",
      contentFormat: "passage",
    });
    expect(fetchFavicon).not.toHaveBeenCalled();
    expect(items).toHaveLength(1);
    expect(items[0].content).toContain("Relevant passage");
  });

  test("never requests the page or its favicon when Web.IQ fails", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: false,
      status: 500,
      statusText: "Server Error",
      json: async () => ({}),
    });

    await expect(
      provider.getContextItems(
        PAGE_URL,
        extrasFor({ ...webIq, browse: {} }, fetchMock),
      ),
    ).rejects.toThrow("Web.IQ Browse could not read");

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toBe(
      "https://api.microsoft.ai/v3/browse",
    );
    expect(fetchFavicon).not.toHaveBeenCalled();
  });

  test("asks for a message when passages need a query", async () => {
    const fetchMock = vi.fn();

    await expect(
      provider.getContextItems(
        PAGE_URL,
        extrasFor({ ...webIq, browse: {} }, fetchMock, "   "),
      ),
    ).rejects.toThrow("Add your question to the message that contains @url");

    expect(fetchMock).not.toHaveBeenCalled();
    expect(fetchFavicon).not.toHaveBeenCalled();
  });

  test("does not need a query when the key returns full pages", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => browseBody,
    });

    await provider.getContextItems(
      PAGE_URL,
      extrasFor(
        { ...webIq, browse: { contentFormat: "markdown" } },
        fetchMock,
        "",
      ),
    );

    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toMatchObject({
      contentFormat: "markdown",
    });
  });
});

describe("without webSearch.browse", () => {
  test.each([
    ["no webSearch", undefined],
    ["Web.IQ without browse", webIq],
    ["the Continue provider", { provider: "continue" as const }],
  ])("keeps fetching the page directly with %s", async (_name, webSearch) => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      statusText: "OK",
      text: async () =>
        "<html><head><title>Direct page</title></head><body><article><p>Direct body</p></article></body></html>",
    });

    const items = await provider.getContextItems(
      PAGE_URL,
      extrasFor(webSearch, fetchMock),
    );

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(String(fetchMock.mock.calls[0][0])).toBe(PAGE_URL);
    expect(fetchFavicon).toHaveBeenCalledTimes(1);
    expect(items).toHaveLength(1);
    expect(items[0].uri).toEqual({ type: "url", value: PAGE_URL });
  });
});
