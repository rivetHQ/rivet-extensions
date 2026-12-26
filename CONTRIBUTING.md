# Add an extension

1. Fork this repository.
2. Copy `extensions/rivet.orange-mode` to `extensions/yourname.your-theme`.
3. Edit `extension.toml`. `id` must equal the folder name.
4. Add your content and open a pull request. One extension per pull request.

Don't edit `index.json` or `packages/`; they are built automatically.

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

To check locally: `node scripts/build-index.mjs --check`
