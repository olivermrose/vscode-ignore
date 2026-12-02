import type { Dialect } from "./flavors";
import { matchesEntry } from "./pattern";
import type { Pattern } from "./pattern";

export interface TreeEntry {
	name: string;
	isDirectory: boolean;
}

/**
 * Lists a directory relative to the pattern root (`""` is the root itself), or
 * returns `undefined` if it can't be read.
 */
export type ReadDirectory = (relDir: string) => Promise<TreeEntry[] | undefined>;

export interface PatternMatch {
	path: string;
	isDirectory: boolean;
}

export interface PatternAnalysis {
	/**
	 * Entries the pattern matches directly, capped at {@link AnalyzeOptions.matchLimit}.
	 */
	matches: PatternMatch[];
	fileCount: number;
	folderCount: number;

	/**
	 * Set when removing the pattern wouldn't change what's ignored. Holds the
	 * index of the pattern that makes it redundant, or `null` for a negation
	 * that has nothing to re-include.
	 */
	coveredBy?: number | null;

	/**
	 * Set for a negation that can never apply because git doesn't look inside
	 * excluded directories. Holds the index of the pattern excluding the
	 * parent.
	 */
	blockedBy?: number;

	/**
	 * The parent directory that's excluded when {@link blockedBy} is set.
	 */
	blockedDirectory?: string;
}

export interface Analysis {
	patterns: PatternAnalysis[];

	/**
	 * Whether the entry limit was reached, meaning matches and coverage are
	 * incomplete.
	 */
	truncated: boolean;
}

export interface AnalyzeOptions {
	dialect: Exclude<Dialect, "none">;
	readDirectory: ReadDirectory;

	/**
	 * Stop walking after this many entries.
	 */
	maxEntries?: number;

	/**
	 * Maximum number of matches stored per pattern (counts are always exact).
	 */
	matchLimit?: number;
	isCancelled?: () => boolean;
}

export class AnalysisCancelledError extends Error {
	public constructor() {
		super("Analysis cancelled");
	}
}

interface QueuedEntry {
	dir: string;
	inherited: number[];
}

export async function analyze(patterns: Pattern[], options: AnalyzeOptions): Promise<Analysis> {
	const {
		dialect,
		readDirectory,
		maxEntries = 100_000,
		matchLimit = 1_000,
		isCancelled = () => false,
	} = options;

	const results: PatternAnalysis[] = patterns.map(() => ({
		matches: [],
		fileCount: 0,
		folderCount: 0,
	}));

	// Docker can re-include paths inside excluded directories, so it only
	// skips them when there are no negations (the same shortcut Docker itself
	// takes).
	const canReinclude = dialect === "docker" && patterns.some((pattern) => pattern.negated);
	const inheritsMatches = dialect === "docker";

	// Each matched entry's list of matching pattern indices, in ascending order
	const entryMatches: number[][] = [];
	// Indices into `entryMatches` for each pattern
	const patternEntries: number[][] = patterns.map(() => []);

	const excludedDirectories = new Map<string, number>();

	const queue: QueuedEntry[] = [
		{
			dir: "",
			inherited: [],
		},
	];

	let visited = 0;
	let truncated = false;

	for (let q = 0; q < queue.length && !truncated; q++) {
		if (isCancelled()) {
			throw new AnalysisCancelledError();
		}

		const { dir, inherited } = queue[q];
		const entries = await readDirectory(dir);
		if (!entries) {
			continue;
		}

		for (const entry of entries) {
			// Git never considers `.git`, whether it's a repository directory
			// or the file that worktrees and submodules use
			if (entry.name === ".git") {
				continue;
			}

			if (++visited > maxEntries) {
				truncated = true;
				break;
			}

			const relPath = dir ? `${dir}/${entry.name}` : entry.name;
			const direct: number[] = [];

			for (let i = 0; i < patterns.length; i++) {
				if (!matchesEntry(patterns[i], relPath, entry.isDirectory)) {
					continue;
				}

				direct.push(i);

				const result = results[i];

				if (entry.isDirectory) {
					result.folderCount++;
				} else {
					result.fileCount++;
				}

				if (result.matches.length < matchLimit) {
					result.matches.push({ path: relPath, isDirectory: entry.isDirectory });
				}
			}

			const matching = inherited.length ? mergeSorted(inherited, direct) : direct;
			let ignored = false;

			if (matching.length) {
				const id = entryMatches.push(matching) - 1;

				for (const i of matching) {
					patternEntries[i].push(id);
				}

				ignored = !patterns[matching[matching.length - 1]].negated;
			}

			if (!entry.isDirectory) {
				continue;
			}

			if (ignored && !canReinclude) {
				excludedDirectories.set(
					normalizeKey(relPath, patterns),
					matching[matching.length - 1],
				);

				continue;
			}

			queue.push({
				dir: relPath,
				inherited: inheritsMatches ? matching : [],
			});
		}
	}

	const removed = findRedundantPatterns(patterns, results, entryMatches, patternEntries);

	findShadowedPatterns(patterns, results, excludedDirectories, dialect);
	pointAtSurvivors(results, removed);

	return { patterns: results, truncated };
}

/**
 * Greedily removes patterns, last to first, whenever doing so leaves every
 * entry's final verdict unchanged.
 *
 * Going in reverse means that between two equivalent patterns the earlier one
 * is kept, and because each removal is checked against the patterns still
 * remaining, all flagged patterns can be removed together.
 */
function findRedundantPatterns(
	patterns: Pattern[],
	results: PatternAnalysis[],
	entryMatches: number[][],
	patternEntries: number[][],
): boolean[] {
	const removed: boolean[] = patterns.map(() => false);

	for (let p = patterns.length - 1; p >= 0; p--) {
		const entries = patternEntries[p];
		if (!entries.length) {
			continue;
		}

		const coverers = new Map<number | null, number>();
		let removable = true;

		const ignores = !patterns[p].negated;

		for (const id of entries) {
			// The last three surviving patterns matching this entry, latest first
			const [last, previous, beforePrevious] = lastKept(entryMatches[id], removed, 3);
			const ignoredBy = (index: number | undefined) =>
				index !== undefined && !patterns[index].negated;

			let coverer: number | null;

			if (last === p) {
				if (ignores !== ignoredBy(previous)) {
					removable = false;
					break;
				}

				coverer = previous ?? null;
			} else if (ignoredBy(last) === ignores) {
				// A later pattern of the same kind decides this entry regardless
				coverer = last;
			} else if (previous !== p) {
				// A later negation overrides a different pattern, which is what covers this one
				coverer = ignoredBy(previous) === ignores ? previous! : last;
			} else if (ignores && ignoredBy(beforePrevious) === ignoredBy(last)) {
				// This is the pattern a later negation makes an exception to. Removing it
				// wouldn't change the verdict today, but would leave the negation pointless.
				removable = false;
				break;
			} else {
				coverer = beforePrevious ?? last;
			}

			coverers.set(coverer, (coverers.get(coverer) ?? 0) + 1);
		}

		if (removable) {
			removed[p] = true;
			results[p].coveredBy = mostFrequent(coverers);
		}
	}

	return removed;
}

/**
 * The last `count` indices in `matching` that haven't been removed, latest first.
 */
function lastKept(matching: number[], removed: boolean[], count: number): number[] {
	const kept: number[] = [];

	for (let k = matching.length - 1; k >= 0 && kept.length < count; k--) {
		if (!removed[matching[k]]) {
			kept.push(matching[k]);
		}
	}

	return kept;
}

/**
 * A pattern referenced as the cause of a diagnostic can itself be redundant.
 * Follow the chain so messages point at a pattern that will survive.
 */
function pointAtSurvivors(results: PatternAnalysis[], removed: boolean[]): void {
	function resolve(index: number | null): number | null {
		while (index !== null && removed[index] && results[index].coveredBy != null) {
			index = results[index].coveredBy!;
		}

		return index;
	}

	for (const result of results) {
		if (result.coveredBy != null) {
			result.coveredBy = resolve(result.coveredBy);
		}

		if (result.blockedBy !== undefined) {
			result.blockedBy = resolve(result.blockedBy)!;
		}
	}
}

/**
 * Handles patterns with no live matches whose literal parent directory was
 * excluded, and therefore never walked.
 */
function findShadowedPatterns(
	patterns: Pattern[],
	results: PatternAnalysis[],
	excludedDirectories: Map<string, number>,
	dialect: AnalyzeOptions["dialect"],
): void {
	for (let i = 0; i < patterns.length; i++) {
		const pattern = patterns[i];
		const result = results[i];

		if (result.fileCount || result.folderCount) {
			continue;
		}

		for (const parent of pattern.literalParents) {
			const excluder = excludedDirectories.get(normalizeKey(parent, patterns));
			if (excluder === undefined) {
				continue;
			}

			if (!pattern.negated) {
				result.coveredBy = excluder;
			} else if (dialect === "git") {
				result.blockedBy = excluder;
				result.blockedDirectory = parent;
			}

			break;
		}
	}
}

export interface PathStatus {
	ignored: boolean;

	/**
	 * Index of the deciding pattern, if any pattern matched.
	 */
	pattern?: number;

	/**
	 * Set when the decision came from a parent directory rather than the path
	 * itself.
	 */
	via?: string;
}

export function checkPath(
	patterns: Pattern[],
	dialect: AnalyzeOptions["dialect"],
	relPath: string,
	isDirectory: boolean,
): PathStatus {
	const segments = relPath.split("/");

	let decider = -1;
	let via: string | undefined;

	for (let i = 0; i < segments.length; i++) {
		const current = segments.slice(0, i + 1).join("/");
		const isLast = i === segments.length - 1;
		const currentIsDirectory = !isLast || isDirectory;

		let last = -1;

		for (let p = patterns.length - 1; p >= 0; p--) {
			if (matchesEntry(patterns[p], current, currentIsDirectory)) {
				last = p;
				break;
			}
		}

		if (dialect === "git") {
			if (!isLast && last !== -1 && !patterns[last].negated) {
				return {
					ignored: true,
					pattern: last,
					via: current,
				};
			}

			if (isLast) {
				decider = last;
			}
		} else if (last > decider) {
			// Docker: the last pattern matching the path or any parent wins
			decider = last;
			via = isLast ? undefined : current;
		}
	}

	if (decider === -1) {
		return { ignored: false };
	}

	return {
		ignored: !patterns[decider].negated,
		pattern: decider,
		via,
	};
}

function mergeSorted(a: number[], b: number[]): number[] {
	if (!b.length) {
		return a;
	}

	const merged: number[] = [];

	let i = 0;
	let j = 0;

	while (i < a.length || j < b.length) {
		const next = j >= b.length || (i < a.length && a[i] <= b[j]) ? a[i++] : b[j++];

		if (merged[merged.length - 1] !== next) {
			merged.push(next);
		}
	}

	return merged;
}

function mostFrequent(counts: Map<number | null, number>): number | null {
	let best: number | null = null;
	let bestCount = 0;

	for (const [key, count] of counts) {
		// Prefer pointing at a real pattern over "nothing to re-include"
		if (count > bestCount || (key !== null && best === null)) {
			best = key;
			bestCount = count;
		}
	}

	return best;
}

function normalizeKey(relPath: string, patterns: Pattern[]): string {
	return patterns[0]?.ignoreCase ? relPath.toLowerCase() : relPath;
}

/**
 * Finds patterns that repeat an earlier one and can be deleted safely, mapping
 * each to the earlier copy. A repeat isn't reported when an opposite pattern
 * sits between the copies, as in `a`, `!a`, `a`, because then the repeat is
 * what decides the outcome.
 */
export function findDuplicates(patterns: Pattern[]): Map<number, number> {
	const duplicates = new Map<number, number>();
	const lastSeen = new Map<string, number>();

	for (let i = 0; i < patterns.length; i++) {
		const { text, negated } = patterns[i];
		const previous = lastSeen.get(text);
		lastSeen.set(text, i);

		if (previous === undefined) {
			continue;
		}

		let flipped = false;

		for (let k = previous + 1; k < i && !flipped; k++) {
			flipped = patterns[k].negated !== negated;
		}

		if (!flipped) {
			duplicates.set(i, duplicates.get(previous) ?? previous);
		}
	}

	return duplicates;
}
