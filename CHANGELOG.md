# Changelog

## 4.0.0

**Requires VS Code 1.110 or later.**

### Fixes

- Match patterns with real gitignore semantics. Negations (`!foo`) now match, `/foo` no longer searches from the file system root, unanchored patterns like `foo` match at any depth, and patterns in nested ignore files are relative to their own directory. This fixes inaccurate match counts, links, and diagnostics.
- Fix the empty-file template prompt appearing for non-ignore files instead of ignore files, and fix "Don't Ask Again" not saving
- Fix **New File** not overwriting or appending when the file already exists, and opening the file after cancelling
- Fix **Ignore Path** asking which file to use when there's only one, writing anyway when that prompt was cancelled, and not being available for folders
- Fix `#` in the middle of a pattern being highlighted as a comment
- Fix completions not appearing after `!` and using the wrong replacement range on indented lines
- Fix `.tokeignore` being created as `.tokeiignore`, and register `.solhintignore` instead of `.solhint`
- Fix the language configuration (comment toggling, brackets) being left out of the published extension
- Fix covered-pattern detection missing patterns inside excluded directories, and reporting both patterns when two are equivalent

### Features

- Add ineffective negation diagnostics for `!` patterns that can't apply because git doesn't look inside excluded directories
- Add hover explanations that describe what a pattern does and list its matches
- Add the **Check Ignore Status** command, which shows which pattern ignores a path
- Add a **Check Ignore Status** tool for Copilot and other chat agents (`#ignoreStatus`), so they can ask which pattern ignores a path
- Drag files from the Explorer into an ignore file, or copy and paste them, to insert them as escaped patterns relative to that file
- Toggle Line Comment puts `#` in the first column, since git treats an indented `#` as part of a pattern
- Ignore file pickers show icons from your file icon theme
- **Add to Ignore File** supports multiple selection, writes paths relative to the chosen ignore file, adds a trailing `/` for folders, escapes special characters, skips paths that are already ignored, and offers to create a `.gitignore` when none applies
- Add editor, operating system, and tool templates (macOS, Windows, VisualStudioCode, JetBrains, and more) that GitHub's API doesn't list
- Select multiple templates at once. Templates are cached and keep working offline.
- **New Ignore File** works in any folder from the Explorer and marks files that already exist
- Docker semantics for `.dockerignore`, `.containerignore`, and `*.dockerignore`
- Add `.containerignore`, `.cursorignore`, `.fdignore`, `.geminiignore`, `.ignore`, and `.rgignore`
- Code lenses distinguish files from folders, and clicking a folder reveals it in the Explorer
- Quick fixes delete the whole line and can remove all diagnostics of one kind at once
- Diagnostics are faded as unnecessary, link to the related pattern, and support `hint` and `info` severities
- File extension completions after `*.` are ranked by how common they are in the workspace

### Performance

- Analyze each document once per edit and share the result between diagnostics, code lenses, links, and hovers, instead of globbing the workspace once per line per feature on every keystroke
- Skip excluded directories (like `node_modules`) while scanning, cache directory listings, and debounce diagnostics
- Reduce bundle size from 99 KB to 30 KB by removing all runtime dependencies

## 3.1.0

- Add path tooltips
- Look for ignore files in additional directories
- Remove diagnostics when document is closed
- Don't open template on non-ignore files

## 3.0.0

- Add `.distignore` and `.terraformignore` support
- Add parser
- Add covered pattern diagnostics
- Add duplicate pattern diagnostics
- Add unused pattern diagnostics
- Add quick fix code actions for diagnostics
- Add code lenses
- Add configuration for diagnostics
- Add configuration for code lens
- Remove autocomplete for signatures

## 2.1.0

- Add support for basic glob completions

## 2.0.1

- Fix dependency issue

## 2.0.0

- Add support for more ignore files
- Add 2 commands; `Ignore: New File` and `Ignore: Ignore File`
- Add path completion
- Add completion for Git pathspec signatures
- Improve syntax highlighting

## 1.0.0

- Initial release
