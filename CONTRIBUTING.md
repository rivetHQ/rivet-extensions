# Contributing

Thanks for adding to the Rivet registry. The whole registry is declarative:
Rivet reads text files and never executes package code.

## Manifest

`extension.toml` is required. Only a small TOML subset is read by the app:

```toml
id = "org.example.package"
name = "Example package"
version = "1.0.0"
schema_version = 1
authors = ["Your Name"]
description = "One or two sentences shown in the registry."
repository = "https://github.com/you/repo"
provides = ["themes", "snippets"]
categories = ["themes"]
symbol = "paintpalette.fill"
tint = "#FF375F"
```

- `id` is stable and namespaced. Use a domain or GitHub handle.
- `version` follows semver. Bump it for every change users should receive.
- `provides` can contain `themes`, `icon-themes`, `snippets`, `languages`,
  `mcp-servers`, `language-servers` and `debug-adapters`. The build script also
  derives it from the folders you add.
- `categories` is optional. Use `themes`, `icons`, `languages`, `snippets` or
  `tools`.
- `symbol` is an SF Symbol name and `tint` is a six-digit hex colour used by
  the registry list.

## Content

| Folder | Format |
| --- | --- |
| `themes/` | VS Code-style theme JSON (`name`, `type`, `colors`, `tokenColors`) |
| `icon-themes/` | `{ "name": ..., "files": { ... }, "folders": { ... } }` |
| `snippets/` | One object with snippet names, or `snippets.json` at the root |
| `languages/<name>/language.toml` | id, name, extensions, comments, keywords, types, regex rules |
| `mcp/servers.json` | remote HTTP/HTTPS MCP declarations |
| `language-servers/servers.json` | LSP declarations (surfaced in the app) |
| `debuggers/adapters.json` | DAP declarations (surfaced in the app) |

LSP and DAP declarations are informational on iOS: Rivet cannot spawn local
processes. MCP servers can be tested over HTTPS.

Themes must be your own work or a licensed port. Credit the original author in
the manifest description or a `LICENSE` file inside the package.

## Validation

Run the same script CI uses:

```sh
node scripts/build-index.mjs
```

It checks ids, paths, file sizes and text encoding, then rewrites `index.json`.
Open a pull request with your package folder. Don't edit `index.json` by hand.
