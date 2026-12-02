import { describe, expect, it } from "vitest";

import { analyze, checkPath, findDuplicates } from "../src/language/analyze";
import { parsePatterns } from "../src/language/pattern";
import { tree } from "./helpers";

const FILES = [
	".gitignore",
	"README.md",
	"debug.log",
	"error.log",
	"src/index.ts",
	"src/util.ts",
	"src/generated/a.ts",
	"build/out.js",
	"build/keep.txt",
	"node_modules/pkg/index.js",
	"node_modules/pkg/README.md",
	"logs/today.log",
	".git/HEAD",
];

async function run(text: string, dialect: "git" | "docker" = "git", files = FILES) {
	const patterns = parsePatterns(text, { dialect });
	const analysis = await analyze(patterns, { dialect, readDirectory: tree(files) });

	return {
		patterns,
		analysis,
		/**
		 * Look up a pattern's analysis by its text
		 */
		get(patternText: string) {
			const index = patterns.findIndex((p) => p.text === patternText);
			if (index === -1) {
				throw new Error(`no pattern ${patternText}`);
			}
			return analysis.patterns[index];
		},
		/**
		 * Pattern text for an index
		 */
		text(index: number | null | undefined) {
			return index == null ? index : patterns[index].text;
		},
	};
}

describe("matches", () => {
	it("counts files and folders separately", async () => {
		const { get } = await run("*.log\nsrc/");

		expect(get("*.log")).toMatchObject({ fileCount: 3, folderCount: 0 });
		expect(get("src/")).toMatchObject({ fileCount: 0, folderCount: 1 });
	});

	it("never walks .git", async () => {
		const { get } = await run("HEAD");

		expect(get("HEAD").fileCount).toBe(0);
	});

	it("does not look inside excluded directories", async () => {
		const { get } = await run("node_modules/\nREADME.md");

		expect(get("README.md").matches.map((m) => m.path)).toEqual(["README.md"]);
	});

	it("caps stored matches but keeps exact counts", async () => {
		const patterns = parsePatterns("*.ts", { dialect: "git" });
		const analysis = await analyze(patterns, {
			dialect: "git",
			readDirectory: tree(FILES),
			matchLimit: 1,
		});
		expect(analysis.patterns[0].matches).toHaveLength(1);
		expect(analysis.patterns[0].fileCount).toBe(3);
	});

	it("reports truncation", async () => {
		const patterns = parsePatterns("*.ts", { dialect: "git" });
		const analysis = await analyze(patterns, {
			dialect: "git",
			readDirectory: tree(FILES),
			maxEntries: 3,
		});
		expect(analysis.truncated).toBe(true);
	});
});

describe("coverage", () => {
	it("flags a later pattern covered by an earlier one", async () => {
		const { get, text } = await run("*.log\ndebug.log");

		expect(get("*.log").coveredBy).toBeUndefined();
		expect(text(get("debug.log").coveredBy)).toBe("*.log");
	});

	it("flags an earlier pattern covered by a later one", async () => {
		const { get, text } = await run("debug.log\n*.log");

		expect(text(get("debug.log").coveredBy)).toBe("*.log");
		expect(get("*.log").coveredBy).toBeUndefined();
	});

	it("keeps the first of two equivalent patterns", async () => {
		const { get, text } = await run("README.md\n/README.md");

		expect(get("README.md").coveredBy).toBeUndefined();
		expect(text(get("/README.md").coveredBy)).toBe("README.md");
	});

	it("does not flag a pattern that a negation depends on", async () => {
		const { get } = await run("*.log\n!debug.log");

		expect(get("*.log").coveredBy).toBeUndefined();
		expect(get("!debug.log").coveredBy).toBeUndefined();
	});

	it("does not flag a pattern when negations re-include every match", async () => {
		const { get } = await run("src/*\n!src/index.ts\n!src/util.ts\n!src/generated/");

		expect(get("src/*").coveredBy).toBeUndefined();
		expect(get("!src/index.ts").coveredBy).toBeUndefined();
		expect(get("!src/util.ts").coveredBy).toBeUndefined();
		expect(get("!src/generated/").coveredBy).toBeUndefined();
	});

	it("points a pattern beside a negation's base at that base", async () => {
		const { get, text } = await run("src/*\nsrc/util.ts\n!src/util.ts", "git", ["src/util.ts"]);

		expect(get("src/*").coveredBy).toBeUndefined();
		expect(text(get("src/util.ts").coveredBy)).toBe("src/*");
	});

	it("does not flag a pattern overridden only between two negations", async () => {
		const { get } = await run("*.log\n!debug.log\ndebug.log");

		expect(get("debug.log").coveredBy).toBeUndefined();
		// `!debug.log` is now pointless, since debug.log gets ignored again right after
		expect(get("!debug.log").coveredBy).not.toBeUndefined();
	});

	it("flags a negation that has nothing to re-include", async () => {
		const { get } = await run("!README.md");

		expect(get("!README.md").coveredBy).toBeNull();
	});

	it("flags patterns inside an excluded directory", async () => {
		const { get, text } = await run("build/\nbuild/out.js");

		expect(text(get("build/out.js").coveredBy)).toBe("build/");
	});

	it("points patterns in excluded directories at a surviving pattern", async () => {
		const { get, text } = await run("build\nbuild/\nbuild/out.js");

		expect(text(get("build/").coveredBy)).toBe("build");
		expect(text(get("build/out.js").coveredBy)).toBe("build");
	});

	it("skips .git files as well as directories", async () => {
		const { get } = await run(".*", "git", ["sub/.git", "sub/.env"]);

		expect(get(".*").fileCount).toBe(1);
	});

	it("resolves chains to a surviving pattern", async () => {
		const { get, text } = await run("*.log\ndebug.log\ndebug.log");

		expect(text(get("debug.log").coveredBy)).toBe("*.log");
	});

	it("can remove every flagged pattern at once without changing anything", async () => {
		const source =
			"*.log\ndebug.log\n/debug.log\n!error.log\nerror.log\nsrc/\nsrc/*.ts\n!README.md";
		const { patterns, analysis } = await run(source);
		const kept = patterns.filter((_, i) => analysis.patterns[i].coveredBy === undefined);

		for (const file of FILES.filter((f) => !f.startsWith(".git/"))) {
			expect(checkPath(kept, "git", file, false).ignored, file).toBe(
				checkPath(patterns, "git", file, false).ignored,
			);
		}
	});
});

describe("blocked negations", () => {
	it("flags a negation inside an excluded directory", async () => {
		const { get, text } = await run("build/\n!build/keep.txt");
		const result = get("!build/keep.txt");

		expect(text(result.blockedBy)).toBe("build/");
		expect(result.blockedDirectory).toBe("build");
	});

	it("allows the build/* workaround", async () => {
		const { get } = await run("build/*\n!build/keep.txt");

		expect(get("!build/keep.txt").fileCount).toBe(1);
		expect(get("!build/keep.txt").blockedBy).toBeUndefined();
		expect(get("!build/keep.txt").coveredBy).toBeUndefined();
	});

	it("does not apply to docker", async () => {
		const { get } = await run("build\n!build/keep.txt", "docker");

		expect(get("!build/keep.txt").fileCount).toBe(1);
		expect(get("!build/keep.txt").blockedBy).toBeUndefined();
		expect(get("build").coveredBy).toBeUndefined();
	});
});

describe("docker", () => {
	it("matches children through their parents", async () => {
		const { get, text } = await run("build\nbuild/out.js", "docker");

		expect(text(get("build/out.js").coveredBy)).toBe("build");
	});

	it("only matches root-level files without **", async () => {
		const { get } = await run("*.md\n**/*.ts", "docker");

		expect(get("*.md").fileCount).toBe(1);
		expect(get("**/*.ts").fileCount).toBe(3);
	});
});

describe("checkPath", () => {
	const patterns = parsePatterns("*.log\n!keep.log\nbuild/\n!build/keep.txt", { dialect: "git" });

	it("reports the deciding pattern", () => {
		expect(checkPath(patterns, "git", "a/debug.log", false)).toEqual({
			ignored: true,
			pattern: 0,
		});
		expect(checkPath(patterns, "git", "keep.log", false)).toEqual({
			ignored: false,
			pattern: 1,
		});
		expect(checkPath(patterns, "git", "src/a.ts", false)).toEqual({ ignored: false });
	});

	it("reports exclusion through a parent directory", () => {
		expect(checkPath(patterns, "git", "build/keep.txt", false)).toEqual({
			ignored: true,
			pattern: 2,
			via: "build",
		});
	});

	it("lets docker re-include inside excluded directories", () => {
		const docker = parsePatterns("build\n!build/keep.txt", { dialect: "docker" });

		expect(checkPath(docker, "docker", "build/keep.txt", false)).toEqual({
			ignored: false,
			pattern: 1,
			via: undefined,
		});
		expect(checkPath(docker, "docker", "build/out.js", false)).toEqual({
			ignored: true,
			pattern: 0,
			via: "build",
		});
	});
});

function duplicates(text: string) {
	return [...findDuplicates(parsePatterns(text, { dialect: "git" }))];
}

/**
 * Deterministic PRNG (mulberry32), so randomized failures reproduce.
 */
function random(seed: number): () => number {
	return () => {
		seed = (seed + 0x6d2b79f5) | 0;
		let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
		t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}

describe("findDuplicates", () => {
	it("maps repeats to the first copy", () => {
		expect(duplicates("a\nb\na\na")).toEqual([
			[2, 0],
			[3, 0],
		]);
	});

	it("allows patterns of the same polarity in between", () => {
		expect(duplicates("a\nb\na")).toEqual([[2, 0]]);
		expect(duplicates("!a\n!b\n!a")).toEqual([[2, 0]]);
	});

	it("does not flag a repeat that undoes a negation", () => {
		expect(duplicates("a/x\n!a/x\na/x")).toEqual([]);
		expect(duplicates("!a\nb\n!a")).toEqual([]);
	});
});

describe("removing everything flagged", () => {
	// Randomized search: removing every flagged pattern (covered or duplicate) at once must
	// leave every path's verdict unchanged
	const files = ["a/x", "a/y", "b", "a/b/c", "c.log", "d/c.log"];
	const pool = [
		"a",
		"a/",
		"!a",
		"a/x",
		"!a/x",
		"*.log",
		"!c.log",
		"b",
		"!b",
		"a/*",
		"!a/b",
		"**/c.log",
		"d/",
	];

	for (const dialect of ["git", "docker"] as const) {
		it(`never changes a verdict (${dialect})`, async () => {
			const next = random(dialect === "git" ? 1 : 2);
			const failures: string[] = [];

			for (let iteration = 0; iteration < 5_000; iteration++) {
				const length = 2 + Math.floor(next() * 5);
				const lines = Array.from({ length }, () => pool[Math.floor(next() * pool.length)]);

				const patterns = parsePatterns(lines.join("\n"), { dialect });
				const analysis = await analyze(patterns, { dialect, readDirectory: tree(files) });
				const dupes = findDuplicates(patterns);
				const kept = patterns.filter(
					(_, i) => analysis.patterns[i].coveredBy === undefined && !dupes.has(i),
				);

				for (const file of files) {
					const before = checkPath(patterns, dialect, file, false).ignored;
					const after = checkPath(kept, dialect, file, false).ignored;

					if (before !== after) {
						failures.push(`${JSON.stringify(lines)} changes ${file}`);
					}
				}
			}

			expect(failures).toEqual([]);
		});
	}
});
