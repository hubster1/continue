# Microsoft Web.IQ Implementation Progress

## Implemented

- Added a top-level `webSearch` YAML configuration schema.
- Added Microsoft Web.IQ endpoint, API key, language, region, mode, safe-search,
  and maximum-response-length settings.
- Added `WebSearchConfig` to the runtime `ContinueConfig`.
- Kept the API key out of `BrowserSerializedContinueConfig`.
- Preserved Continue's existing web-search proxy as the default when
  `webSearch` is omitted.
- Routed both the built-in `search_web` tool and `@Web` context provider through
  the configured provider.
- Implemented Web.IQ's `POST` request with the `x-apikey` header.
- Converted Web.IQ evidence and citations into Continue context items.
- Added explicit errors for unsuccessful, invalid JSON, and malformed Web.IQ
  responses.
- Added focused provider and configuration schema tests.
- Updated the configuration reference and web-search documentation.

## Configuration

```yaml
webSearch:
  provider: microsoft-web-iq
  endpoint: https://api.microsoft.ai/v3/auto
  apiKey: ${{ secrets.WEB_IQ_API_KEY }}
  language: en
  region: US
  mode: lite
  safeSearch: strict
  maxResponseLength: 30000
```

Only `provider`, `endpoint`, and `apiKey` are required. The remaining fields use
the defaults shown above.

## Validation status

`git diff --check` passes.

The focused provider and schema tests pass:

```powershell
npm run vitest --prefix core -- context/providers/WebContextProvider.vitest.ts tools/implementations/searchWeb.vitest.ts tools/searchWebGating.vitest.ts
npm test --prefix packages/config-yaml -- --runInBand src/schemas/webSearch.test.ts
npm run tsc:check --prefix core
npm run build --prefix packages/config-yaml
```

The Web.IQ provider tests passed all 8 assertions, the schema tests passed all
3 assertions, and core TypeScript checking passed.

## VS Code test build

A test VSIX was built for Windows x64:

```text
extensions/vscode/build/continueiq-win32-x64-1.3.40.vsix
```

The VSIX uses extension ID `Continue.continueiq` and display name
`ContinueIQ - Web.IQ Test`. The existing `Continue.continue` extension remains
installed but disabled to avoid command and view contribution conflicts.

VS Code activated `Continue.continueiq` on `onStartupFinished`. The installed
extension contains:

- The generated `webSearch` configuration schema
- The compiled Web.IQ request implementation
- The `x-apikey` request header
- The Web.IQ citation-to-context conversion

A live Web.IQ call was not made because the API key was available only in
masked form. To test the request, add the configuration above to the local
Continue configuration with the complete key, then invoke the built-in
`search_web` tool from ContinueIQ.

The generated schema was refreshed, core lint passed, and `git diff --check`
passed.

## Response normalization fix

The first live search exposed a stricter response-validator assumption than
the Web.IQ API provides. Citation metadata fields may be omitted or `null`.

The provider now requires only a valid evidence content string and normalizes
optional citation metadata before building `ContextItem` values. A regression
test covers omitted evidence type, null citation fields, and null citations.

The fixed provider passes 9 focused core tests, TypeScript checking, lint, and
`git diff --check`. The ContinueIQ VSIX was rebuilt and reinstalled.

## Mixed-result fix

Web.IQ can return a successful result array containing later entries with
`evidence.content: null`. Rejecting any such entry caused the entire search to
fail even when earlier entries were usable.

The provider now:

- Accepts a valid Web.IQ `results` array
- Maps entries with non-empty evidence content support
- Skips entries whose evidence or evidence content is missing or null
- Returns the remaining usable `ContextItem` values

This behavior is covered by a mixed valid/null result test. The focused suite
now passes 10 tests, TypeScript checking, lint, and `git diff --check`. The
ContinueIQ VSIX was rebuilt and reinstalled with this fix.

## Web.IQ Browse for `fetch_url_content`

`fetch_url_content` can now read pages through the Web.IQ Browse API
(`POST /v3/browse`) instead of requesting them from the local machine.

```yaml
webSearch:
  provider: microsoft-web-iq
  endpoint: https://api.microsoft.ai/v3/auto
  apiKey: ${{ secrets.WEB_IQ_API_KEY }}
  browse:
    contentFormat: passage
    liveCrawl: fallback
```

Implemented in `core/context/providers/WebIqBrowse.ts` and routed from
`core/tools/implementations/fetchUrlContent.ts` only when `webSearch.browse` is
present:

- Optional `query` argument on the tool, required for `passage`.
- No direct request, favicon request, or fallback to a direct fetch.
- URLs with credentials, non-HTTP(S) schemes, localhost, private ranges, and
  single-label hosts are refused before anything is sent.
- Pending live crawls (HTTP 202) are retried up to three times, honoring
  `retryAfter` with each wait capped at 8 seconds.
- Web.IQ error codes are mapped to actionable messages; the API key is never
  included.
- `endpoint` and `browse.endpoint` now require HTTPS. The HTTPS check no longer
  throws on malformed URLs, which also fixes the Foundry IQ endpoint check.

Verified live against the configured key: passage retrieval, live-crawl
fallback with a canonicalized URL, the passage-only 403, both 404 modes
(including the real pending-crawl retries), and the local-URL refusal.

The configured key has passage access only. Passages are capped at 3000
characters, so the result is an excerpt, not the whole page. Full-document
formats (`text`, `markdown`, `html`) need a Web.IQ support request.

## `@url` through Browse

The `@url` context provider uses the same Browse client when `webSearch.browse`
is present (`core/context/providers/URLContextProvider.ts`):

- The page and its favicon are never requested from this machine, and there is
  no fallback to a direct fetch if Browse fails.
- The text of the user's message is the passage query. If it is empty and the
  format is `passage`, the provider asks the user to add their question to the
  message instead of calling Web.IQ.
- Without `webSearch.browse`, `@url` behaves exactly as before.
- `@url` only exists when `context` contains `provider: url`; it is not one of
  the default context providers.
