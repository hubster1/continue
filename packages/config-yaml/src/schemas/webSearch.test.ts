import { configYamlSchema } from "./index.js";

const baseConfig = {
  name: "Web search test",
  version: "1.0.0",
  schema: "v1",
};

test("accepts Microsoft Web.IQ configuration", () => {
  const result = configYamlSchema.safeParse({
    ...baseConfig,
    webSearch: {
      provider: "microsoft-web-iq",
      endpoint: "https://api.microsoft.ai/v3/auto",
      apiKey: "${{ secrets.WEB_IQ_API_KEY }}",
      language: "en",
      region: "EU",
      mode: "lite",
      safeSearch: "strict",
      maxResponseLength: 30000,
    },
  });

  expect(result.success).toBe(true);
});

test("requires endpoint and API key for Microsoft Web.IQ", () => {
  const result = configYamlSchema.safeParse({
    ...baseConfig,
    webSearch: {
      provider: "microsoft-web-iq",
    },
  });

  expect(result.success).toBe(false);
});

test("rejects an unknown web search provider", () => {
  const result = configYamlSchema.safeParse({
    ...baseConfig,
    webSearch: {
      provider: "unknown",
    },
  });

  expect(result.success).toBe(false);
});

test("accepts a Foundry IQ documentation crawler", () => {
  const result = configYamlSchema.safeParse({
    ...baseConfig,
    docs: [
      {
        name: "Product documentation",
        startUrl: "https://docs.example.com",
        crawler: {
          provider: "foundry-iq",
          endpoint: "https://example.search.windows.net",
          indexName: "documentation",
          apiKey: "${{ secrets.AZURE_SEARCH_QUERY_KEY }}",
          contentField: "content",
          urlField: "url",
          titleField: "title",
          contentFormat: "markdown",
          maxDocuments: 5000,
          filter: "contentType eq 'docs'",
          search: "documentation",
        },
      },
    ],
  });

  expect(result.success).toBe(true);
});

test("requires HTTPS for a Foundry IQ endpoint", () => {
  const result = configYamlSchema.safeParse({
    ...baseConfig,
    docs: [
      {
        name: "Product documentation",
        startUrl: "https://docs.example.com",
        crawler: {
          provider: "foundry-iq",
          endpoint: "http://example.search.windows.net",
          indexName: "documentation",
          apiKey: "test-key",
          contentField: "content",
          urlField: "url",
        },
      },
    ],
  });

  expect(result.success).toBe(false);
});

const webIq = {
  provider: "microsoft-web-iq",
  endpoint: "https://api.microsoft.ai/v3/auto",
  apiKey: "test-key",
};

test("accepts Web.IQ Browse settings", () => {
  const result = configYamlSchema.safeParse({
    ...baseConfig,
    webSearch: {
      ...webIq,
      browse: {
        endpoint: "https://api.microsoft.ai/v3/browse",
        contentFormat: "markdown",
        maxLength: 50000,
        liveCrawl: "fallback",
        renderDynamicPages: true,
      },
    },
  });

  expect(result.success).toBe(true);
});

test("accepts an empty Web.IQ browse section that enables Browse with defaults", () => {
  const result = configYamlSchema.safeParse({
    ...baseConfig,
    webSearch: { ...webIq, browse: {} },
  });

  expect(result.success).toBe(true);
});

test.each([
  ["content format", { contentFormat: "pdf" }],
  ["maxLength below the range", { maxLength: 0 }],
  ["maxLength above the range", { maxLength: 500001 }],
  ["live crawl mode", { liveCrawl: "always" }],
  ["non-HTTPS endpoint", { endpoint: "http://api.microsoft.ai/v3/browse" }],
])("rejects an invalid Web.IQ browse %s", (_name, browse) => {
  const result = configYamlSchema.safeParse({
    ...baseConfig,
    webSearch: { ...webIq, browse },
  });

  expect(result.success).toBe(false);
});

test("requires HTTPS for the Web.IQ endpoint", () => {
  const result = configYamlSchema.safeParse({
    ...baseConfig,
    webSearch: { ...webIq, endpoint: "http://api.microsoft.ai/v3/auto" },
  });

  expect(result.success).toBe(false);
});

test.each([
  ["Web.IQ endpoint", { webSearch: { ...webIq, endpoint: "not a url" } }],
  [
    "Web.IQ browse endpoint",
    { webSearch: { ...webIq, browse: { endpoint: "not a url" } } },
  ],
  [
    "Foundry IQ endpoint",
    {
      docs: [
        {
          name: "Product documentation",
          startUrl: "https://docs.example.com",
          crawler: {
            provider: "foundry-iq",
            endpoint: "not a url",
            indexName: "documentation",
            apiKey: "test-key",
            contentField: "content",
            urlField: "url",
          },
        },
      ],
    },
  ],
])("reports a malformed %s as a validation error", (_name, section) => {
  const parse = () => configYamlSchema.safeParse({ ...baseConfig, ...section });

  expect(parse).not.toThrow();
  expect(parse().success).toBe(false);
});
