# Rivet Extensions

The community registry for the Rivet code editor. Extensions are plain text
data (themes, icon themes, snippets, language rules, server declarations).
They contain no code that Rivet runs.

Each extension is a folder in `extensions/`. After a merge to `main`, GitHub
Actions packs every folder into `index.json`, the one file the app downloads.

See [CONTRIBUTING.md](CONTRIBUTING.md) to add one.
