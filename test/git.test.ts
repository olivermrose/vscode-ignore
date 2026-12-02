import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import process from "node:process";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { checkPath } from "../src/language/analyze";
import { parsePatterns } from "../src/language/pattern";

// Compares our matcher against git itself on a fixture repository
const hasGit = (() => {
	try {
		execFileSync("git", ["--version"]);
		return true;
	} catch {
		return false;
	}
})();

const GITIGNORE = String.raw`
# comments and blanks are skipped

*.log
!important.log
/root-only.txt
build/
!build/keep.txt
dist/*
!dist/keep.js
docs/**/*.tmp
**/cache
foo/**
[ab]?.cfg
[!x]y.dat
\#literal
\!bang
trailing-space\
spaces
nested/deep/file.txt
*.min.*
src/**/generated/
a**b
[^/]k
[z-aq]
foo[bar
tabfoo
 lead
bs\
`;

const FILES = [
	"app.log",
	"important.log",
	"logs/server.log",
	"logs/important.log",
	"root-only.txt",
	"sub/root-only.txt",
	"build/out.js",
	"build/keep.txt",
	"sub/build/x.js",
	"dist/bundle.js",
	"dist/keep.js",
	"dist/sub/deep.js",
	"docs/a.tmp",
	"docs/x/y/b.tmp",
	"docs/x/y/b.md",
	"cache/c1",
	"pkg/cache/c2",
	"foo/bar.txt",
	"foo/baz/qux.txt",
	"foo.txt",
	"a1.cfg",
	"c1.cfg",
	"ay.dat",
	"xy.dat",
	"#literal",
	"!bang",
	// Windows can't create files whose names end in a space
	...(process.platform === "win32" ? [] : ["trailing-space "]),
	"spaces",
	"nested/deep/file.txt",
	"other/nested/deep/file.txt",
	"app.min.js",
	"src/generated/g.ts",
	"src/lib/generated/g.ts",
	"src/lib/generated.ts",
	"ab",
	"axxb",
	"src/index.ts",
	"ak",
	"sub/ak",
	"q",
	"foo[bar",
	"tabfoo",
	"lead",
	// Backslashes aren't allowed in Windows filenames
	...(process.platform === "win32" ? [] : ["bs\\"]),
];

let dir: string;

describe.skipIf(!hasGit)("agreement with git", () => {
	beforeAll(() => {
		dir = fs.mkdtempSync(path.join(os.tmpdir(), "vscode-ignore-"));

		execFileSync("git", ["init", "-q"], { cwd: dir });
		execFileSync("git", ["config", "core.ignorecase", "false"], { cwd: dir });
		// Keep the developer's global excludes out of the comparison
		fs.writeFileSync(path.join(dir, "empty-excludes"), "");
		execFileSync("git", ["config", "core.excludesFile", path.join(dir, "empty-excludes")], {
			cwd: dir,
		});
		fs.writeFileSync(path.join(dir, ".gitignore"), GITIGNORE);

		for (const file of FILES) {
			fs.mkdirSync(path.join(dir, path.dirname(file)), { recursive: true });
			fs.writeFileSync(path.join(dir, file), "");
		}
	});

	afterAll(() => {
		if (dir) {
			fs.rmSync(dir, { recursive: true, force: true });
		}
	});

	it("agrees on every file", () => {
		const output = execFileSync(
			"git",
			["ls-files", "--others", "--ignored", "--exclude-standard", "-z"],
			{ cwd: dir, encoding: "utf8" },
		);
		const ignoredByGit = new Set(output.split("\0").filter(Boolean));
		const patterns = parsePatterns(GITIGNORE, { dialect: "git" });

		const disagreements = FILES.filter(
			(file) => checkPath(patterns, "git", file, false).ignored !== ignoredByGit.has(file),
		).map((file) => `${file} (git: ${ignoredByGit.has(file) ? "ignored" : "included"})`);

		expect(disagreements).toEqual([]);
		// Sanity check that the fixture exercises both outcomes
		expect(ignoredByGit.size).toBeGreaterThan(10);
		expect(ignoredByGit.size).toBeLessThan(FILES.length - 3);
	});
});
