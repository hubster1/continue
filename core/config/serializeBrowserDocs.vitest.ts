import { expect, test } from "vitest";
import { SiteIndexingConfig } from "..";
import { serializeBrowserDocs } from "./serializeBrowserDocs";

test("does not serialize Foundry IQ crawler credentials to the browser", () => {
  const docs: SiteIndexingConfig[] = [
    {
      title: "Product documentation",
      startUrl: "https://docs.example.com",
      crawler: {
        provider: "foundry-iq",
        endpoint: "https://example.search.windows.net",
        indexName: "documentation",
        apiKey: "query-key",
        contentField: "content",
        urlField: "url",
      },
    },
  ];

  const serialized = serializeBrowserDocs(docs);

  expect(serialized).toEqual([
    {
      title: "Product documentation",
      startUrl: "https://docs.example.com",
    },
  ]);
  expect(JSON.stringify(serialized)).not.toContain("query-key");
  expect(docs[0].crawler?.apiKey).toBe("query-key");
});
