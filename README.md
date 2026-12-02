# VSCode Ignore

Language support for `.gitignore`, `.dockerignore`, and 40+ other ignore files. Inspired by [idea-gitignore](https://github.com/JetBrains/idea-gitignore).

## Features

- **Syntax highlighting** for wildcards, character classes, negations, escapes, and comments.
- **Diagnostics** with quick fixes:
    - **Covered patterns** that have no effect because other patterns already handle everything they match, such as `debug.log` after `*.log`.
    - **Duplicate patterns**.
    - **Ineffective negations**: git can't re-include a file inside an excluded directory, so `!build/keep.txt` does nothing after `build/`. (Use `build/*` instead.)
    - **Unused patterns** that don't match anything (off by default).
- **Match counts** above each pattern. Click one to peek at the matching files.
- **Hover explanations** that describe what a pattern does in plain English and list what it matches.
- **Path completions** relative to the ignore file, plus file extension completions after `*.`.
- **Links** from patterns that name a single file.
- **Drag and drop or paste** files from the Explorer to insert them as patterns relative to the ignore file.
- **Chat tool**: Copilot and other agents can reference `#ignoreStatus` to find out whether paths are ignored and which pattern is responsible.
- **Comment toggling** puts `#` in the first column, where git requires it.
- **Templates** from [GitHub's gitignore collection](https://github.com/github/gitignore). Pick several at once (e.g. Node, macOS, and VisualStudioCode), including the editor and operating system templates that GitHub's API doesn't list. Templates are cached, so they keep working offline once fetched.

### Commands

| Command                         | Description                                                                                                                                                                                    |
| ------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Ignore: New Ignore File...**  | Create an ignore file, optionally from templates. Also in the Explorer context menu for folders.                                                                                               |
| **Ignore: Add Templates**       | Append templates to the current ignore file.                                                                                                                                                   |
| **Ignore: Add to Ignore File**  | Add the selected files or folders to an ignore file. Works with multiple selection in the Explorer, writes paths relative to the chosen ignore file, and skips paths that are already ignored. |
| **Ignore: Check Ignore Status** | Show which ignore files exclude a path and which pattern is responsible, like `git check-ignore -v`.                                                                                           |

### How matching works

Patterns are matched with gitignore semantics, which most tools follow (npm, Prettier, ESLint, and others). This includes nested ignore files, which are relative to their own directory. `.dockerignore` and `.containerignore` use Docker's rules, where every pattern is relative to the build context and paths inside excluded directories can be re-included. `.hgignore` defaults to regular expressions, so it only gets highlighting and duplicate detection.

The matcher is tested against git itself. On macOS and Windows, matching is case-insensitive, like git's default there.

## Settings

| Setting                            | Default    | Description                                                                                 |
| ---------------------------------- | ---------- | ------------------------------------------------------------------------------------------- |
| `ignore.codeLensMatches`           | `true`     | Show match counts above each pattern.                                                       |
| `ignore.lint.coveredPatterns`      | `"warn"`   | Severity for covered patterns.                                                              |
| `ignore.lint.duplicatePatterns`    | `"warn"`   | Severity for duplicate patterns.                                                            |
| `ignore.lint.ineffectiveNegations` | `"warn"`   | Severity for negations that can't take effect.                                              |
| `ignore.lint.unusedPatterns`       | `"off"`    | Severity for patterns that match nothing.                                                   |
| `ignore.newFileConflictBehavior`   | `"prompt"` | What to do when a new ignore file already exists: `"prompt"`, `"append"`, or `"overwrite"`. |
| `ignore.promptOnEmptyFile`         | `true`     | Offer templates when an empty ignore file is opened.                                        |

Lint severities can be `"off"`, `"hint"`, `"info"`, `"warn"`, or `"error"`.

## Supported Files

<details>
<summary>46 filenames, plus <code>*.dockerignore</code>, <code>.git/info/exclude</code>, <code>~/.config/git/ignore</code>, and any other <code>.*ignore</code> file</summary>
<br>

| Filename                                                                                                                       | Tool                                                                                                                                       |
| ------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------ |
| [`.alexignore`](https://github.com/get-alex/alex#alexignore)                                                                   | [alex](https://alexjs.com/)                                                                                                                |
| [`.bazelignore`](https://bazel.build/run/bazelrc#bazelignore)                                                                  | [Bazel](https://bazel.build/)                                                                                                              |
| [`.boringignore`](http://darcs.net/Using/Configuration#boring)                                                                 | [Darcs](http://darcs.net/)                                                                                                                 |
| [`.bzrignore`](http://doc.bazaar.canonical.com/bzr.dev/en/user-reference/ignore-help.html?highlight=ignore)                    | [Bazaar](http://bazaar.canonical.com/en/)                                                                                                  |
| [`.cfignore`](https://docs.cloudfoundry.org/devguide/deploy-apps/prepare-to-deploy.html#exclude)                               | [Cloud Foundry](https://www.cloudfoundry.org/)                                                                                             |
| [`.chefignore`](https://docs.chef.io/chef_repo/#chefignore-files)                                                              | [Chef](https://www.chef.io/)                                                                                                               |
| `.containerignore`                                                                                                             | [Podman](https://podman.io/)                                                                                                               |
| `.cursorignore`                                                                                                                | [Cursor](https://cursor.com/)                                                                                                              |
| [`.cvsignore`](https://www.gnu.org/software/trans-coord/manual/cvs/html_node/cvsignore.html)                                   | [Concurrent Versions System](https://www.gnu.org/software/trans-coord/manual/cvs/html_node/What-is-CVS_003f.html#What-is-CVS_003f)         |
| [`.deployignore`](https://www.deployhq.com/support/excluded-files#deployignore)                                                | [DeployHQ](https://www.deployhq.com/)                                                                                                      |
| [`.distignore`](https://developer.wordpress.org/cli/commands/dist-archive/)                                                    | [WordPress CLI](https://developer.wordpress.org/cli/commands/)                                                                             |
| [`.dockerignore`](https://docs.docker.com/engine/reference/builder/#dockerignore-file)                                         | [Docker](https://www.docker.com/)                                                                                                          |
| [`.ebignore`](https://docs.aws.amazon.com/elasticbeanstalk/latest/dg/eb-cli3-configuration.html#eb-cli3-ebignore)              | [AWS Elastic Beanstalk](https://aws.amazon.com/elasticbeanstalk/)                                                                          |
| [`.eleventyignore`](https://www.11ty.dev/docs/ignores/#ignore-template-files)                                                  | [Eleventy](https://www.11ty.dev/)                                                                                                          |
| [`.eslintignore`](https://eslint.org/docs/user-guide/configuring/ignoring-code#the-eslintignore-file)                          | [ESLint](https://eslint.org/)                                                                                                              |
| `.fdignore`                                                                                                                    | [fd](https://github.com/sharkdp/fd)                                                                                                        |
| `.flooignore`                                                                                                                  | [Floobits](https://floobits.com/)                                                                                                          |
| [`.gcloudignore`](https://cloud.google.com/sdk/gcloud/reference/topic/gcloudignore)                                            | [Google Cloud](https://cloud.google.com/)                                                                                                  |
| `.geminiignore`                                                                                                                | [Gemini CLI](https://github.com/google-gemini/gemini-cli)                                                                                  |
| [`.gitignore`](https://git-scm.com/docs/gitignore)                                                                             | [Git](https://git-scm.com/)                                                                                                                |
| [`.helmignore`](https://helm.sh/docs/chart_template_guide/helm_ignore_file/)                                                   | [Helm](https://helm.sh/)                                                                                                                   |
| [`.hgignore`](https://www.mercurial-scm.org/wiki/.hgignore)                                                                    | [Mercurial](https://www.mercurial-scm.org/)                                                                                                |
| `.ignore`                                                                                                                      | [ripgrep](https://github.com/BurntSushi/ripgrep), [fd](https://github.com/sharkdp/fd), and others                                          |
| [`.jpmignore`](https://udn.realityripple.com/docs/Archive/Add-ons/Add-on_SDK/Tools/jpmignore)                                  | [Mozilla Jetpack](https://wiki.mozilla.org/Jetpack)                                                                                        |
| [`.jshintignore`](https://jshint.com/docs/cli/#ignoring-files)                                                                 | [JSHint](https://jshint.com/about/)                                                                                                        |
| `.markdownlintignore`                                                                                                          | [markdownlint](https://github.com/DavidAnson/markdownlint#markdownlint)                                                                    |
| `.mtn-ignore`                                                                                                                  | [monotone](https://www.monotone.ca/)                                                                                                       |
| `.nodemonignore`                                                                                                               | [nodemon](https://nodemon.io/)                                                                                                             |
| [`.npmignore`](https://docs.npmjs.com/cli/v8/using-npm/developers#keeping-files-out-of-your-package)                           | [npm](https://docs.npmjs.com/about-npm)                                                                                                    |
| [`.nuxtignore`](https://nuxtjs.org/docs/features/configuration#nuxtignore)                                                     | [Nuxt](https://nuxtjs.org/)                                                                                                                |
| [`.p4ignore`](https://www.perforce.com/manuals/cmdref/Content/CmdRef/P4IGNORE.html)                                            | [Perforce](https://www.perforce.com/)                                                                                                      |
| [`.prettierignore`](https://prettier.io/docs/en/ignore.html#ignoring-files-prettierignore)                                     | [Prettier](https://prettier.io/)                                                                                                           |
| `.rgignore`                                                                                                                    | [ripgrep](https://github.com/BurntSushi/ripgrep)                                                                                           |
| [`.slugignore`](https://devcenter.heroku.com/articles/slug-compiler#ignoring-files-with-slugignore)                            | [Heroku Slug Compiler](https://devcenter.heroku.com/articles/slug-compiler)                                                                |
| `.solhintignore`                                                                                                               | [Solhint](https://protofire.github.io/solhint/)                                                                                            |
| [`.stignore`](https://docs.syncthing.net/users/ignoring.html)                                                                  | [Syncthing](https://syncthing.net/)                                                                                                        |
| [`.stylelintignore`](https://stylelint.io/user-guide/ignore-code#files-entirely)                                               | [Stylelint](https://stylelint.io/)                                                                                                         |
| [`.stylintignore`](https://github.com/SimenB/stylint#stylintignore)                                                            | [Stylint](https://simenb.github.io/stylint/)                                                                                               |
| [`.swagger-codegen-ignore`](https://github.com/swagger-api/swagger-codegen/#ignore-file-format)                                | [Swagger Codegen](https://swagger.io/tools/swagger-codegen/)                                                                               |
| `.terraformignore`                                                                                                             | [Terraform](https://www.terraform.io/)                                                                                                     |
| [`.tfignore`](https://docs.microsoft.com/en-us/azure/devops/repos/tfvc/add-files-server?view=azure-devops#tfignore-file-rules) | [Team Foundation](https://docs.microsoft.com/en-us/azure/devops/repos/tfvc/what-is-tfvc?view=azure-devops#team-foundation-version-control) |
| [`.tokeignore`](https://github.com/XAMPPRocky/tokei#excluding-folders)                                                         | [Tokei](https://github.com/XAMPPRocky/tokei#readme)                                                                                        |
| [`.upignore`](https://apex.sh/docs/up/configuration/#ignoring_files)                                                           | [Up](https://apex.sh/docs/up/)                                                                                                             |
| [`.vercelignore`](https://vercel.com/guides/prevent-uploading-sourcepaths-with-vercelignore)                                   | [Vercel](https://vercel.com/)                                                                                                              |
| [`.vscodeignore`](https://code.visualstudio.com/api/working-with-extensions/publishing-extension#using-.vscodeignore)          | [VSCode Extension API](https://code.visualstudio.com/api)                                                                                  |
| `.yarnignore`                                                                                                                  | [Yarn](https://yarnpkg.com/)                                                                                                               |

</details>

## Development

```sh
pnpm install
pnpm check              # typecheck, lint, format check, unit tests
pnpm test:integration   # runs the extension inside VS Code (defaults to the minimum supported version)
```

Press <kbd>F5</kbd> in VS Code to launch an Extension Development Host.
