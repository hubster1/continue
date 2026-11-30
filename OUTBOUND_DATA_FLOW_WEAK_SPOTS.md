# Continue Outbound Data-Flow Weak Spots

## Scope

This table covers residual network, logging, and persistence paths in Continue
that can expose prompts, code, search queries, URLs, metadata, or credentials.
It distinguishes paths active in the current Microsoft IQ profile from features
that are only reachable when configured.

This is a technical risk inventory, not a legal conclusion.

| #   | Weak spot                                                                                      | Data that can leave or persist                                                                      | Trigger                                                                            | Current IQ-profile assessment                                                                                                                          | Recommended control                                                                                                                                  | Suitable replacement                                                                                                                       |
| --- | ---------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| 1   | Continue web-search proxy                                                                      | Query, result count, Continue key, timestamp, extension version, OS, unique client identifier       | `webSearch.provider: continue` or omitted `webSearch`                              | Avoid; Web.IQ now replaces it                                                                                                                          | Require `webSearch.provider: microsoft-web-iq`; network-block the `/web` host                                                                        | **Microsoft Web.IQ**                                                                                                                       |
| 2   | Continue docs-crawl proxy                                                                      | `startUrl`, crawl depth/limit, metadata headers                                                     | Default `docs` crawler                                                             | Avoid; Foundry IQ now replaces it                                                                                                                      | Require `crawler.provider: foundry-iq`; block the `/crawl` host                                                                                      | **Foundry IQ/Azure AI Search index** with an approved ingestion pipeline                                                                   |
| 3   | Direct URL fetching                                                                            | Requested URL, client IP/network metadata, response content; content can later enter a model prompt | `fetch_url_content` invocation                                                     | Mitigated when `webSearch.browse` is set: Web.IQ fetches the page, so there is no direct request, favicon request, or fallback. Still direct otherwise | Set `webSearch.browse` and keep the tool permission-gated; otherwise block the tool or allowlist destinations                                        | **Web.IQ Browse** (passages only unless the key has full document access); organization-controlled egress proxy for literal page retrieval |
| 4   | URL context provider/favicon fetching                                                          | URL and favicon/page requests to arbitrary sites                                                    | `@url`, direct URL context, docs favicon discovery without an explicit favicon     | Active if manually invoked; not covered by `webSearch.browse`                                                                                          | Disable or restrict URL-context usage; provide explicit `faviconUrl`; review every destination                                                       | **Web.IQ**, Foundry IQ index, or an approved URL-fetch gateway                                                                             |
| 5   | Local docs crawler                                                                             | URLs and crawl requests sent directly to documentation hosts                                        | `useLocalCrawling: true` or fallback from failed hosted crawler                    | Inactive when Foundry IQ is selected; Foundry IQ has no fallback                                                                                       | Do not configure unless source is approved; block fallback in strict profiles                                                                        | **Foundry IQ/Azure AI Search**                                                                                                             |
| 6   | Foundry IQ/Azure Search ingestion                                                              | Query/key, imported document content, index metadata; local chunks/embeddings are retained          | `docs[].crawler.provider: foundry-iq`                                              | Intended Microsoft path; key removed from browser serialization                                                                                        | Query key with least privilege, HTTPS, private endpoint/firewall, approved region and retention                                                      | **Foundry IQ/Azure AI Search** itself                                                                                                      |
| 7   | Foundry IQ source URL/favicons                                                                 | Requests to `startUrl` domain for metadata in some docs paths                                       | Missing explicit favicon on non-Foundry modes; previously also affected Foundry IQ | Fixed for Foundry IQ; explicit favicon URLs can still cause a direct request                                                                           | Leave `faviconUrl` unset or use an approved data URI/Microsoft-hosted asset                                                                          | None needed for Foundry IQ; omit favicon                                                                                                   |
| 8   | Microsoft Foundry model calls                                                                  | Prompts, selected code, chat history, context items, completion options, key/token                  | Chat, edit, apply, autocomplete, summarize, rerank, and embeddings                 | Intended model path; data handling still requires service verification                                                                                 | Use approved Foundry resource, private endpoint/network controls, managed identity where supported, minimal context, disable unnecessary diagnostics | **Microsoft Foundry**                                                                                                                      |
| 9   | Other model providers and their model catalogs                                                 | Prompts/code for configured providers; provider metadata during catalog discovery                   | Selecting another model provider or model-catalog discovery                        | Avoid; not part of the approved IQ profile                                                                                                             | Restrict configuration to Foundry endpoints; block provider hosts at egress                                                                          | **Microsoft Foundry**                                                                                                                      |
| 10  | Continue Hub/remote config                                                                     | Configuration, tokens, hub-selected blocks/secrets, and workspace associations                      | `remoteConfigServerUrl` and user token; Hub-backed configuration                   | Not active unless configured                                                                                                                           | Leave remote config unset; use local YAML and local secret storage                                                                                   | Local `config.yaml` plus approved secret store                                                                                             |
| 11  | Remote indexing cache                                                                          | Cache keys, artifact type, and repository name                                                      | Codebase indexing while `remoteConfigServerUrl` and user token are configured      | Not active unless Continue server is configured                                                                                                        | Leave remote config unset; disable remote cache use in strict profiles                                                                               | Local SQLite/LanceDB indexing                                                                                                              |
| 12  | MCP servers                                                                                    | Prompts/tool inputs, file paths, query data, credentials, and server responses                      | Any configured MCP server/tool invocation                                          | Inactive in current example                                                                                                                            | Require per-server approval, least privilege, managed identity, endpoint allowlist, and audit                                                        | Approved local MCP server, approved Azure/Microsoft MCP endpoint, or direct Azure SDK integration                                          |
| 13  | Anonymous Continue telemetry                                                                   | Usage metadata and diagnostics; exact payload depends on event producers and effective settings     | Extension usage when effective telemetry setting allows it                         | Must be verified; YAML presence alone is not sufficient                                                                                                | Disable in Continue User Settings and VS Code telemetry; verify with network trace                                                                   | Local event log only; do not use third-party analytics                                                                                     |
| 14  | PostHog or other analytics destination                                                         | Telemetry and usage records                                                                         | Enabling a Continue/CLI analytics integration                                      | Not configured in current file                                                                                                                         | Deny destination; remove analytics credentials and SDK initialization if unused                                                                      | **Azure Application Insights/Log Analytics** only if approved and sanitized; otherwise local logs                                          |
| 15  | Crash/error telemetry such as Sentry                                                           | Exception, stack, host metadata, possibly request context                                           | CLI/diagnostic builds or explicit error-reporting configuration                    | Not present in the VS Code core path reviewed; dependencies exist in CLI                                                                               | Do not enable in protected profiles; configure payload redaction                                                                                     | **Azure Application Insights** with sampling, redaction, EU region, retention and private networking where available                       |
| 16  | Development-data destinations                                                                  | Prompt/completion events, code-bearing event fields, model metadata, feedback                       | `data` destinations                                                                | `data: []` disables remote destinations in the current config                                                                                          | Keep empty; add a destination only after schema/redaction review                                                                                     | Local development-data files; approved **Application Insights/Log Analytics** for aggregate operational events only                        |
| 17  | Local sessions and development-data files                                                      | Prompts, code, search evidence, feedback, model metadata, session history                           | Normal chat and tool use; feedback buttons; development events                     | Data remains on disk even with remote destinations disabled                                                                                            | Define retention, ACLs, encrypted disk, backup exclusions, purge workflow                                                                            | Local encrypted storage; optionally export sanitized operational metadata to Application Insights                                          |
| 18  | Local docs/code index                                                                          | Source code, documentation text, vectors, file paths                                                | Codebase/docs indexing                                                             | Local, but sensitive data remains on disk                                                                                                              | `.continueignore`, `.gitignore`, retention, encryption, access controls                                                                              | Local SQLite/LanceDB or approved **Azure AI Search** for centralized indexing                                                              |
| 19  | Remote images and favicons in the webview                                                      | Remote image URL, browser/client network metadata; image cached in local storage                    | `SafeImg` rendering a remote icon/image                                            | Remaining UI-originated request                                                                                                                        | Disable remote image loading or route through an approved image proxy; cache only approved sources                                                   | Serve icons from the extension; use data URIs; approved Microsoft/CDN allowlist                                                            |
| 20  | Feedback buttons                                                                               | Prompt/development event plus feedback and session/model metadata                                   | User clicks Helpful/Unhelpful                                                      | Written locally; remote only if a data destination is configured                                                                                       | Keep remote data empty; avoid feedback logging in regulated sessions                                                                                 | Local feedback log; sanitized Application Insights counters if metrics are required                                                        |
| 21  | Arbitrary HTTP context provider                                                                | URL, headers, body/query, response content, credentials                                             | Enabling a configured HTTP context provider                                        | Not active in the current config                                                                                                                       | Do not configure; require endpoint and secret allowlists                                                                                             | Direct approved Azure endpoint or MCP server                                                                                               |
| 22  | Google/Serper, Jira, GitHub, GitLab, Discord, database, and other deprecated context providers | Provider-specific queries, tokens, and returned content                                             | Explicitly enabling the provider                                                   | Avoid; not active in the current config                                                                                                                | Remove from configuration; block corresponding hosts                                                                                                 | Web.IQ/Foundry IQ/Microsoft Graph or approved Microsoft/Azure integrations where available                                                 |
| 23  | Package/model registry and update checks                                                       | Extension identity, model/provider lookup, package/config references, network metadata              | Add-model UI, Hub package resolution, extension/update behavior                    | User-triggered or platform-controlled; not part of normal IQ requests                                                                                  | Disable auto-update/discovery where policy permits; cache approved blocks/models; verify hosts                                                       | Internal package mirror/config registry; no direct public registry                                                                         |
| 24  | LaunchDarkly/feature-flag dependency                                                           | Client/site identifier and feature-flag evaluation metadata if initialized                          | SDK initialization and feature-flag evaluation                                     | Dependency exists, but no active initialization path was identified in reviewed core code                                                              | Confirm it is not initialized in the packaged extension; remove dependency if unused                                                                 | Local policy flags; Azure App Configuration if remote configuration is required and approved                                               |
| 25  | Direct GitHub crawler                                                                          | Repository URL, file requests, GitHub token, repository content                                     | Docs `startUrl` is a GitHub URL                                                    | Bypasses Continue crawl proxy but contacts GitHub directly                                                                                             | Prefer Foundry IQ ingestion or an approved GitHub integration; restrict token scope                                                                  | Foundry IQ/Azure AI Search ingestion pipeline; approved GitHub API access                                                                  |
| 26  | Error messages and verbose fetch logging                                                       | Headers, body, tokens, query key, URLs, and response details                                        | `VERBOSE_FETCH` or exception logging                                               | Foundry IQ/Web.IQ errors are redacted now, but global verbose fetch can log headers                                                                    | Keep `VERBOSE_FETCH` unset; centralize secret-header redaction; sanitize error reports                                                               | Local redacted logs; approved Application Insights with explicit field allowlist                                                           |
| 27  | Extension configuration in browser state                                                       | Runtime configuration fields sent to the webview                                                    | Config reload/GUI update                                                           | Web.IQ config is core-only; Foundry IQ `crawler` now stripped from docs serialization                                                                  | Keep credential-bearing blocks out of browser config; add tests for every new provider                                                               | Core-only secret rendering; VS Code SecretStorage/Key Vault-backed secret resolution                                                       |
| 28  | Plaintext configuration keys                                                                   | Web.IQ key, Foundry IQ query key, model API keys                                                    | `config.yaml`                                                                      | Highest-priority operational weak spot; plaintext is current                                                                                           | Rotate all exposed keys; use `${{ secrets.NAME }}`; restrict file permissions/backups                                                                | VS Code SecretStorage, environment secret, or **Azure Key Vault**-backed secret delivery                                                   |

## Replacement guidance

### Local logging

Use local logging for:

- Debugging that may contain code or prompts
- Session transcripts
- Provider failure metadata after secret redaction
- Test evidence

Requirements:

- Defined retention
- Encrypted disk
- Restricted ACLs
- No automatic upload
- Structured redaction for API keys and authorization headers
- Backup exclusion for regulated data

### Azure Application Insights / Log Analytics

Use only for sanitized operational telemetry, for example:

- Request duration and status class
- Provider selection
- Index document counts
- Error category
- Extension version

Do not send:

- Prompts
- Code
- Search queries
- Raw URLs
- Evidence content
- API keys
- Authorization headers
- Full response bodies

Before enabling, verify Azure region, workspace retention, RBAC, diagnostic
settings, and organizational DPA coverage.

### Foundry IQ / Azure AI Search

Best fit for:

- Approved persistent documentation
- Private or organization-owned content
- Controlled ingestion and deletion
- Repeatable `@Docs` retrieval

Not a suitable replacement for:

- Local developer telemetry
- Session logs
- Generic arbitrary URL fetching
- Crash-reporting telemetry

### Web.IQ

Best fit for:

- Current public web search
- Evidence and citation retrieval
- Replacing direct public URL searches
- Reading a specific public URL through Browse (`webSearch.browse`), as
  query-focused passages

Not a complete replacement for:

- Whole-page retrieval (needs full document access on the Web.IQ key)
- Whole-site indexing
- Private documentation
- Telemetry or logging

## Priority order

1. Rotate plaintext credentials and enforce secret references.
2. Keep Web.IQ as the only active web-search provider.
3. Keep Foundry IQ as the only approved docs crawler and do not permit fallback.
4. Disable or allowlist arbitrary URL fetching and URL context.
5. Verify Continue and VS Code telemetry are disabled.
6. Remove or deny Continue Hub, remote index cache, analytics, and unapproved MCP.
7. Define local session/index/development-data retention.
8. Add redaction tests for verbose fetch and error-reporting paths.
9. Validate with firewall/TLS network traces.
