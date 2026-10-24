# Contributing

Thanks for adding to the Rivet registry. The model is the same as Zed's: your
package lives in its **own GitHub repository**, and this registry pins it as a
Git submodule. The whole system is declarative — Rivet reads text files and
never executes package code.

## 1. Build the package

A package is a repository with an `extension.toml` manifest at the root. Only a
small TOML subset is read by the app:

```toml
id = "org.example.package"
name = "Example package"
version = "1.0.0"
schema_version = 1
authors = ["Your Name"]
description = "One or two sentences shown in the registry."
repository = "https://github.com/you/your-package"
provides = ["themes", "snippets"]
categories = ["themes"]
symbol = "paintpalette.fill"
tint = "#FF375F"
```

- `id` is stable and namespaced. Use a domain or GitHub handle. It must match
  `^[a-z0-9][a-z0-9._-]{0,79}$` and cannot include the word `extension`.
- `version` follows semver. Bump it for every change users should receive,
  and tag the release (`git tag v1.0.0`) so Rivet can download that exact
  version from your repository.
- `repository` must be the public `https://github.com/OWNER/REPO` URL of the
  package itself. Rivet installs from this repository's tarball.
- `provides` can contain `themes`, `icon-themes`, `snippets`, `languages`,
  `mcp-servers`, `language-servers` and `debug-adapters`. The build script also
  derives it from the folders you add.
- `categories` is optional. Use `themes`, `icons`, `languages`, `snippets` or
  `tools`.
- `symbol` is an SF Symbol name and `tint` is a six-digit hex colour used by
  the registry list.

## 2. Content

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

## 3. Register the package here

Fork this repository, then:

```sh
# From the fork's root:
git submodule add https://github.com/you/your-package extensions/your.package

# Pin the version in extensions.toml:
```

```toml
[your.package]
submodule = "your.package"
version = "1.0.0"
```

The pinned `version` must match `extension.toml` at the commit the submodule
points to. CI fails otherwise.

## 4. Validation

CI checks out this repository with `submodules: recursive` and runs the same
script you can run locally:

```sh
git submodule update --init --recursive
node scripts/build-index.mjs --check
```

It checks ids, pinned versions, repository URLs, paths, file sizes and text
encoding, then rewrites `index.json`. Don't edit `index.json` by hand.

Limits mirror the app: a package may contain up to 20 MB and 1500 files, all
text, no binaries or symlinks.

## Pull request rules

- A pull request adds or updates **exactly one extension** (this matches Zed's
  rule and keeps review fast).
- Updates move the submodule forward and bump `version` in `extensions.toml`.
- Open at most three PRs at a time and respond to review feedback within
  three weeks.
