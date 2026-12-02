import { describe, expect, it } from "vitest";

import {
	escapePattern,
	matchesEntry,
	parseLine,
	parsePatterns,
	pathToPattern,
} from "../src/language/pattern";

function git(line: string) {
	const pattern = parseLine(line, 0, { dialect: "git" });
	if (!pattern) {
		throw new Error(`"${line}" did not parse to a pattern`);
	}
	return pattern;
}

function docker(line: string) {
	const pattern = parseLine(line, 0, { dialect: "docker" });
	if (!pattern) {
		throw new Error(`"${line}" did not parse to a pattern`);
	}
	return pattern;
}

function matches(line: string, path: string, isDirectory = false) {
	return matchesEntry(git(line), path, isDirectory);
}

describe("parseLine", () => {
	it("skips blank lines and comments", () => {
		expect(parseLine("", 0, { dialect: "git" })).toBeUndefined();
		expect(parseLine("   \t", 0, { dialect: "git" })).toBeUndefined();
		expect(parseLine("# comment", 0, { dialect: "git" })).toBeUndefined();
	});

	it("only treats # in the first column as a comment", () => {
		expect(git("  # indented")).toMatchObject({ text: "  # indented", start: 0 });
	});

	it("treats escaped # and ! as literals", () => {
		expect(git("\\#foo")).toMatchObject({ negated: false, literal: "#foo" });
		expect(git("\\!foo")).toMatchObject({ negated: false, literal: "!foo" });
	});

	it("keeps # in the middle of a pattern", () => {
		expect(git("foo#bar")).toMatchObject({ text: "foo#bar", literal: "foo#bar" });
	});

	it("trims unescaped trailing spaces only, like git", () => {
		expect(git("foo   ")).toMatchObject({ start: 0, end: 3, text: "foo" });
		expect(git("foo\\ ")).toMatchObject({ text: "foo\\ ", literal: "foo " });
		expect(git("foo\t")).toMatchObject({ literal: "foo\t" });
		expect(git(" foo")).toMatchObject({ literal: " foo" });
	});

	it("trims all surrounding whitespace for docker, including after !", () => {
		expect(docker("  foo \t")).toMatchObject({ start: 2, text: "foo", body: "foo" });
		expect(docker("! foo")).toMatchObject({ negated: true, body: "foo" });
	});

	it("parses flags", () => {
		expect(git("!/build/")).toMatchObject({
			body: "build",
			negated: true,
			directoryOnly: true,
			anchored: true,
		});
		expect(git("build/")).toMatchObject({ anchored: false, directoryOnly: true });
		expect(git("a/b")).toMatchObject({ anchored: true, directoryOnly: false });
	});

	it("records literal parents for anchored patterns", () => {
		expect(git("a/b/c/*.js").literalParents).toEqual(["a", "a/b", "a/b/c"]);
		expect(git("a/*/c").literalParents).toEqual(["a"]);
		expect(git("**/a/b").literalParents).toEqual([]);
		expect(git("foo").literalParents).toEqual([]);
	});

	it("tracks line numbers", () => {
		const patterns = parsePatterns("a\n\n# c\r\nb", { dialect: "git" });
		expect(patterns.map((p) => [p.line, p.text])).toEqual([
			[0, "a"],
			[3, "b"],
		]);
	});
});

describe("matchesEntry (git)", () => {
	it("matches unanchored patterns at any depth", () => {
		expect(matches("foo", "foo")).toBe(true);
		expect(matches("foo", "a/b/foo")).toBe(true);
		expect(matches("foo", "a/foobar")).toBe(false);
		expect(matches("*.log", "logs/debug.log")).toBe(true);
	});

	it("anchors patterns containing a slash", () => {
		expect(matches("/foo", "foo")).toBe(true);
		expect(matches("/foo", "a/foo")).toBe(false);
		expect(matches("a/foo", "a/foo")).toBe(true);
		expect(matches("a/foo", "b/a/foo")).toBe(false);
	});

	it("restricts trailing-slash patterns to directories", () => {
		expect(matches("build/", "build", true)).toBe(true);
		expect(matches("build/", "build", false)).toBe(false);
		expect(matches("build/", "src/build", true)).toBe(true);
	});

	it("does not let * or ? cross directories", () => {
		expect(matches("a/*.js", "a/b.js")).toBe(true);
		expect(matches("a/*.js", "a/b/c.js")).toBe(false);
		expect(matches("a?c", "abc")).toBe(true);
		expect(matches("a/?/c", "a/b/c")).toBe(true);
		expect(matches("a?c", "a/c")).toBe(false);
	});

	it("supports **", () => {
		expect(matches("**/foo", "foo")).toBe(true);
		expect(matches("**/foo", "a/b/foo")).toBe(true);
		expect(matches("**/foo/bar", "x/foo/bar")).toBe(true);
		expect(matches("abc/**", "abc", true)).toBe(false);
		expect(matches("abc/**", "abc/x")).toBe(true);
		expect(matches("abc/**", "abc/x/y")).toBe(true);
		expect(matches("a/**/b", "a/b")).toBe(true);
		expect(matches("a/**/b", "a/x/b")).toBe(true);
		expect(matches("a/**/b", "a/x/y/b")).toBe(true);
		expect(matches("a/**/b", "ab/x/b")).toBe(false);
		expect(matches("**", "anything/at/all")).toBe(true);
	});

	it("treats other consecutive asterisks as a single *", () => {
		expect(matches("foo**", "foobar")).toBe(true);
		expect(matches("a/foo**", "a/foo/bar")).toBe(false);
	});

	it("supports character classes", () => {
		expect(matches("[abc].txt", "b.txt")).toBe(true);
		expect(matches("[abc].txt", "d.txt")).toBe(false);
		expect(matches("[!abc].txt", "d.txt")).toBe(true);
		expect(matches("[^abc].txt", "a.txt")).toBe(false);
		expect(matches("[a-c]x", "bx")).toBe(true);
		expect(matches("[]]x", "]x")).toBe(true);
		expect(matches("[[:digit:]]x", "7x")).toBe(true);
		expect(matches("[[:digit:]]x", "ax")).toBe(false);
	});

	it("matches nothing for an unclosed bracket", () => {
		expect(matches("a[b", "a[b")).toBe(false);
	});

	it("ignores reversed ranges but keeps the rest of the class", () => {
		expect(matches("[z-a]", "b")).toBe(false);
		expect(matches("[z-ax]", "x")).toBe(true);
	});

	it("keeps / inside a class from splitting segments", () => {
		expect(matches("[^/]k", "ak")).toBe(true);
		expect(matches("[^/]k", "d/ak")).toBe(false);
	});

	it("matches nothing for a trailing backslash", () => {
		expect(matches("foo\\", "foo\\")).toBe(false);
		expect(matches("*\\", "foo\\")).toBe(false);
	});

	it("rejects unknown character classes, including Object properties", () => {
		expect(matches("[[:constructor:]]", "c")).toBe(false);
		expect(git("[[:constructor:]]").regex).toBeUndefined();
	});

	it("respects escapes", () => {
		expect(matches("\\*.txt", "*.txt")).toBe(true);
		expect(matches("\\*.txt", "a.txt")).toBe(false);
		expect(matches("a\\[b]", "a[b]")).toBe(true);
	});

	it("escapes regex metacharacters", () => {
		expect(matches("a+b(c).txt", "a+b(c).txt")).toBe(true);
		expect(matches("a.txt", "abtxt")).toBe(false);
		expect(matches("*.t+t", "x.ttt")).toBe(false);
	});

	it("supports case-insensitive matching", () => {
		const pattern = parseLine("README.md", 0, { dialect: "git", ignoreCase: true })!;
		expect(matchesEntry(pattern, "readme.MD", false)).toBe(true);
		const dynamic = parseLine("*.LOG", 0, { dialect: "git", ignoreCase: true })!;
		expect(matchesEntry(dynamic, "a.log", false)).toBe(true);
	});
});

describe("matchesEntry (docker)", () => {
	it("anchors every pattern to the root", () => {
		expect(matchesEntry(docker("*.md"), "README.md", false)).toBe(true);
		expect(matchesEntry(docker("*.md"), "docs/README.md", false)).toBe(false);
		expect(matchesEntry(docker("**/*.md"), "docs/README.md", false)).toBe(true);
	});

	it("cleans paths and drops directory-only semantics", () => {
		expect(docker("./foo/../bar/")).toMatchObject({ body: "bar", directoryOnly: false });
		expect(docker("/node_modules")).toMatchObject({ body: "node_modules" });
		expect(matchesEntry(docker("bar/"), "bar", false)).toBe(true);
	});
});

describe("escapePattern", () => {
	it("escapes characters with special meaning", () => {
		expect(escapePattern("a*b?[c]\\d")).toBe("a\\*b\\?\\[c]\\\\d");
		expect(escapePattern("#notes")).toBe("\\#notes");
		expect(escapePattern("!important")).toBe("\\!important");
		expect(escapePattern("trailing ")).toBe("trailing\\ ");
		expect(escapePattern(" leading")).toBe("\\ leading");
	});

	it("round-trips through the parser", () => {
		for (const name of ["a*b", "#x", "!y", "z ", " w", " ", "[q]", "back\\slash"]) {
			expect(matches(escapePattern(name), name)).toBe(true);
		}
	});
});

describe("pathToPattern", () => {
	it("anchors git patterns and marks folders", () => {
		expect(pathToPattern("src/util.ts", false, "git")).toBe("/src/util.ts");
		expect(pathToPattern("build", true, "git")).toBe("/build/");
	});

	it("omits the redundant slashes for docker", () => {
		expect(pathToPattern("build", true, "docker")).toBe("build");
	});

	it("escapes each segment", () => {
		expect(pathToPattern("a*/#notes", false, "git")).toBe("/a\\*/#notes");
		expect(pathToPattern("#notes", false, "git")).toBe("/#notes");
		expect(pathToPattern("#notes/x", false, "docker")).toBe("\\#notes/x");
	});

	it("produces patterns that match only that path", () => {
		const pattern = git(pathToPattern("a/b[1].txt", false, "git"));
		expect(matchesEntry(pattern, "a/b[1].txt", false)).toBe(true);
		expect(matchesEntry(pattern, "x/a/b[1].txt", false)).toBe(false);
	});
});
