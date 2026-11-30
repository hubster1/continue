import { SiteIndexingConfig } from "..";

export function serializeBrowserDocs(
  docs: SiteIndexingConfig[] | undefined,
): SiteIndexingConfig[] | undefined {
  return docs?.map(({ crawler: _crawler, ...doc }) => doc);
}
