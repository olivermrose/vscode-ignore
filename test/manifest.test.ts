import fs from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { flavors, getDialect, getPatternRoot } from "../src/language/flavors";

const pkg = JSON.parse(fs.readFileSync(new URL("../package.json", import.meta.url), "utf8"));

describe("package.json", () => {
	it("registers every supported filename", () => {
		const extensions: string[] = pkg.contributes.languages[0].extensions;

		expect(extensions.toSorted()).toEqual(flavors.map((flavor) => flavor.filename).toSorted());
	});

	it("has unique filenames", () => {
		const filenames = flavors.map((flavor) => flavor.filename);

		expect(new Set(filenames).size).toBe(filenames.length);
	});

	it("contributes every command that's registered", () => {
		const source = fs.readFileSync(
			new URL("../src/commands/index.ts", import.meta.url),
			"utf8",
		);
		const registered = [...source.matchAll(/registerCommand\("([^"]+)"/g)].map(
			(match) => match[1],
		);
		const contributed = pkg.contributes.commands.map(
			(command: { command: string }) => command.command,
		);

		expect(contributed.toSorted()).toEqual(registered.toSorted());
	});
});

describe("flavors", () => {
	it("detects dialects", () => {
		expect(getDialect("/a/.gitignore")).toBe("git");
		expect(getDialect("/a/.dockerignore")).toBe("docker");
		expect(getDialect("/a/api.Dockerfile.dockerignore")).toBe("docker");
		expect(getDialect("/a/.containerignore")).toBe("docker");
		expect(getDialect("/a/.hgignore")).toBe("none");
		expect(getDialect("/a/.git/info/exclude")).toBe("git");
	});

	it("resolves pattern roots", () => {
		const repo = path.resolve("/repo");

		expect(getPatternRoot(path.join(repo, "sub", ".gitignore"))).toBe(path.join(repo, "sub"));
		expect(getPatternRoot(path.join(repo, ".git", "info", "exclude"))).toBe(repo);
		expect(getPatternRoot(path.resolve("/home/me/.config/git/ignore"))).toBeUndefined();
	});
});
