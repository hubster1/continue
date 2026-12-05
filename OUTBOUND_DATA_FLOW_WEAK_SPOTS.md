# Continue Outbound Data-Flow Weak Spots

## Scope

This table covers residual network, logging, and persistence paths in Continue
that can expose prompts, code, search queries, URLs, metadata, or credentials.
It distinguishes paths active in the current Microsoft IQ profile from features
that are only reachable when configured.

Corrected items, the approved Microsoft services (Azure AI Foundry, Web.IQ, and
Foundry IQ), and data stored locally under the user profile (sessions,
development data, and indexes) are not listed.

Telemetry is not listed because this build has none. PostHog, Sentry,
LaunchDarkly, and Application Insights are not imported in `core`, the VS Code
extension, the GUI, or the binary, and their hostnames are absent from the built
VSIX bundle. `launchdarkly-node-client-sdk` is still declared in
`core/package.json`, but it is never imported or bundled.

This is a technical risk inventory, not a legal conclusion.

| #   | Weak spot                                                                                      | Data that can leave or persist                                                                                                                                        | Trigger                                                                                                 | Current IQ-profile assessment                                                                                                                                                                                                           | Recommended control                                                                                                          | Suitable replacement                                                                                                |
| --- | ---------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| 1   | Other model providers and their model catalogs                                                 | Prompts/code for configured providers; the entered API key and requests to `ollama.com`, `openrouter.ai`, or a provider's `/models` endpoint during catalog discovery | Selecting another model provider, or using the Add Model form (`models/fetch`)                          | Avoid; not part of the approved IQ profile                                                                                                                                                                                              | Restrict configuration to Foundry endpoints; block provider hosts at egress                                                  | **Microsoft Foundry**                                                                                               |
| 2   | Remote config and index sync server                                                            | Bearer user token, index cache keys, artifact type, and repository name                                                                                               | `continue.remoteConfigServerUrl` and `continue.userToken` both set in VS Code settings (default `null`) | Not active; no Continue Hub client exists in this build, and requests start only when both settings are set                                                                                                                             | Leave both settings unset in user, workspace, and remote VS Code settings; block the server host at egress                   | Local `config.yaml`, local secret storage, and local SQLite/LanceDB indexing                                        |
| 3   | MCP servers                                                                                    | Prompts/tool inputs, file paths, query data, credentials, and server responses                                                                                        | Any configured MCP server/tool invocation                                                               | Inactive in current example                                                                                                                                                                                                             | Require per-server approval, least privilege, managed identity, endpoint allowlist, and audit                                | Approved local MCP server, approved Azure/Microsoft MCP endpoint, or direct Azure SDK integration                   |
| 4   | Development-data destinations                                                                  | Prompt/completion events, code-bearing event fields, model metadata, feedback, and the bearer key (sent in cleartext to an `http://` destination)                     | `data` destinations                                                                                     | `data: []` disables remote destinations in the current config                                                                                                                                                                           | Keep empty; if used, require HTTPS, level `noCode`, and a schema/redaction review                                            | Local development-data files; approved **Application Insights/Log Analytics** for aggregate operational events only |
| 5   | Remote icons and images in the webview                                                         | Remote icon URL and client network metadata; the icon is cached in local storage                                                                                      | `SafeImg` or a tool icon rendering a remote `faviconUrl` from a `docs` entry or an MCP tool             | Not active in this profile: no remote icon URLs are configured, Foundry IQ docs skip favicons, and chat markdown images stay blocked until clicked. The webview sets no Content-Security-Policy, so nothing else restricts its requests | Do not configure remote icon URLs; use data URIs; add a CSP with `img-src` and `connect-src` allowlists after testing the UI | Serve icons from the extension; use data URIs; approved Microsoft/CDN allowlist                                     |
| 6   | Arbitrary HTTP context provider                                                                | URL, headers, body/query, response content, credentials                                                                                                               | Enabling a configured HTTP context provider                                                             | Not active in the current config                                                                                                                                                                                                        | Do not configure; require endpoint and secret allowlists                                                                     | Direct approved Azure endpoint or MCP server                                                                        |
| 7   | Google/Serper, Jira, GitHub, GitLab, Discord, database, and other deprecated context providers | Provider-specific queries, tokens, and returned content                                                                                                               | Explicitly enabling the provider                                                                        | Avoid; not active in the current config                                                                                                                                                                                                 | Remove from configuration; block corresponding hosts                                                                         | Web.IQ/Foundry IQ/Microsoft Graph or approved Microsoft/Azure integrations where available                          |
| 8   | Verbose fetch logging                                                                          | Full URLs, request bodies (prompts, code), the proxy host, and non-credential headers; credentials are masked                                                         | `VERBOSE_FETCH` environment variable                                                                    | Credential headers, URL parameters and user info, and secret-named body fields are masked; prompts and code are not                                                                                                                     | Keep `VERBOSE_FETCH` unset; never share verbose logs                                                                         | Local redacted logs; approved Application Insights with explicit field allowlist                                    |
| 9   | Plaintext configuration keys                                                                   | Any API key or token written inline in `config.yaml`                                                                                                                  | `config.yaml`                                                                                           | Highest-priority operational weak spot while any key is inline                                                                                                                                                                          | Rotate all exposed keys; use `${{ secrets.NAME }}`; restrict file permissions/backups                                        | VS Code SecretStorage, environment secret, or **Azure Key Vault**-backed secret delivery                            |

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

## Priority order

1. Rotate plaintext credentials and enforce secret references.
2. Keep `data: []`, no MCP servers, no remote icon URLs, and no other model
   providers.
3. Leave `continue.remoteConfigServerUrl` and `continue.userToken` unset.
4. Keep `VERBOSE_FETCH` unset.
5. Validate with firewall/TLS network traces.
