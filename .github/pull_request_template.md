## What does this PR add or update?

<!-- Exactly one extension per pull request. -->

## Checklist

- [ ] This PR adds or updates exactly one extension.
- [ ] The package lives in its own GitHub repository and is registered as a
      Git submodule at `extensions/<id>/`.
- [ ] The new section in `extensions.toml` pins the version shown in the
      package's `extension.toml`.
- [ ] The version is tagged in the package repository as `v<version>`.
- [ ] Every file in the package is text (no binaries, symlinks, executables).
- [ ] Themes and snippets are my own work, or I credited the original author
      and included a compatible licence.
- [ ] I ran `node scripts/build-index.mjs --check` with submodules checked out.

## Package id

`org.example.package`
