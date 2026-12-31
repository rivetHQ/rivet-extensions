# Add an extension

1. Fork this repository.
2. Copy `extensions/rivet.orange-mode` to `extensions/yourname.your-theme`.
3. Edit `extension.toml`. `id` must equal the folder name.
4. Add your content and open a pull request. One extension per pull request.

New extensions: add your GitHub name to `owners.json` under your id.

| Folder | Content |
| --- | --- |
| `themes/` | VS Code style theme JSON |
| `icon-themes/` | file and folder icon JSON |
| `snippets/` | snippet JSON |
| `languages/` | language `.toml` or `.json` |
| `mcp/` | remote MCP server JSON |
| `language-servers/`, `debuggers/` | declarations, listed only |

Rules: text files only (`.toml`, `.json`, `.md`, `.txt`, `LICENSE`), 200 KB per
extension, and only work you have the right to share. To publish an update,
raise `version` (for example 1.0.0 to 1.0.1).

Optional: `min_rivet = "0.20.0"` in `extension.toml` stops older Rivet versions
from installing it.

Required in every extension: `README.md`, `CHANGELOG.md`, `license` and `topics`
(`topics` can instead come from your GitHub `repository`).

## Icon

Optional, choose one:

- Put `icon.png`, `icon.jpg` or `icon.webp` (square, up to 200 KB) in your
  extension folder. This is the recommended way.
- Or add `icon = "https://…"` to `extension.toml`. The host of that link can see
  the address of everyone who views your extension.

Only use pictures you have the right to share.

To check locally: `node scripts/build-index.mjs --check`
