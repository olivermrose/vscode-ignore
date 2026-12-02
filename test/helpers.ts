import type { ReadDirectory, TreeEntry } from "../src/language/analyze";

/**
 * Builds an in-memory tree from a list of paths. Paths ending in `/` are
 * directories.
 */
export function tree(paths: string[]): ReadDirectory {
	const dirs = new Map<string, TreeEntry[]>([["", []]]);

	for (const raw of paths) {
		const isDirectory = raw.endsWith("/");
		const segments = raw.replace(/\/$/, "").split("/");

		for (let i = 0; i < segments.length; i++) {
			const parent = segments.slice(0, i).join("/");
			const current = segments.slice(0, i + 1).join("/");
			const entryIsDirectory = i < segments.length - 1 || isDirectory;
			const siblings = dirs.get(parent)!;

			if (!siblings.some((entry) => entry.name === segments[i])) {
				siblings.push({
					name: segments[i],
					isDirectory: entryIsDirectory,
				});
			}

			if (entryIsDirectory && !dirs.has(current)) {
				dirs.set(current, []);
			}
		}
	}

	return async (dir) => dirs.get(dir);
}
