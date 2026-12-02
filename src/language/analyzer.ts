import path from "node:path";
import process from "node:process";

import { CancellationError, EventEmitter, Range, workspace } from "vscode";
import type { CancellationToken, Disposable, Event, Position, TextDocument } from "vscode";

import { AnalysisCancelledError, analyze } from "./analyze";
import type { Analysis } from "./analyze";
import type { FileTree } from "./fileTree";
import { getDialect, getPatternRoot } from "./flavors";
import type { Dialect } from "./flavors";
import { parsePatterns } from "./pattern";
import type { Pattern } from "./pattern";

export interface DocumentAnalysis {
	dialect: Dialect;
	patterns: Pattern[];

	/**
	 * Absolute directory that patterns are relative to, when the file system
	 * was analyzed.
	 */
	root?: string;

	/**
	 * Absent when the file system wasn't analyzed (unsupported dialect, not in
	 * a workspace, etc.)
	 */
	analysis?: Analysis;
}

interface CacheEntry {
	version: number;
	result: Promise<DocumentAnalysis>;
	cancel: () => void;
}

/**
 * Git uses case-insensitive matching by default on case-insensitive file
 * systems, which are the defaults on macOS and Windows.
 */
const IGNORE_CASE = process.platform === "darwin" || process.platform === "win32";

/**
 * Parses and analyzes ignore documents, sharing one result per document version
 * between every feature that needs it.
 */
export class IgnoreAnalyzer implements Disposable {
	readonly #cache = new Map<string, CacheEntry>();
	readonly #emitter = new EventEmitter<void>();
	readonly #subscriptions: Disposable[];

	/**
	 * Fires when previously returned results may be stale because files changed on disk.
	 */
	public readonly onDidChange: Event<void> = this.#emitter.event;

	public constructor(private readonly tree: FileTree) {
		this.#subscriptions = [
			tree.onDidChange(() => this.#invalidate()),
			workspace.onDidCloseTextDocument((document) => this.#forget(document)),
			workspace.onDidChangeWorkspaceFolders(() => this.#invalidate()),
		];
	}

	/**
	 * Parses the document without touching the file system.
	 */
	public parse(document: TextDocument): Pattern[] {
		return parseIgnoreText(document.fileName, document.getText());
	}

	public async get(document: TextDocument, token?: CancellationToken): Promise<DocumentAnalysis> {
		const key = document.uri.toString();
		let entry = this.#cache.get(key);

		if (!entry || entry.version !== document.version) {
			entry?.cancel();

			let cancelled = false;

			entry = {
				version: document.version,
				result: this.#compute(document, () => cancelled),
				cancel: () => (cancelled = true),
			};

			// Don't cache cancellations; the next request recomputes
			entry.result.catch(() => {
				if (this.#cache.get(key) === entry) {
					this.#cache.delete(key);
				}
			});

			this.#cache.set(key, entry);
		}

		const result = await entry.result.catch((error: unknown) => {
			throw error instanceof AnalysisCancelledError ? new CancellationError() : error;
		});

		if (token?.isCancellationRequested) {
			throw new CancellationError();
		}

		return result;
	}

	public dispose(): void {
		this.#invalidate();
		this.#emitter.dispose();

		for (const subscription of this.#subscriptions) {
			subscription.dispose();
		}
	}

	async #compute(document: TextDocument, isCancelled: () => boolean): Promise<DocumentAnalysis> {
		const dialect = getDialect(document.fileName);
		const patterns = this.parse(document);
		const root = getAnalysisRoot(document);

		if (dialect === "none" || !root) {
			return { dialect, patterns };
		}

		const analysis = await analyze(patterns, {
			dialect,
			isCancelled,
			readDirectory: (dir) => this.tree.read(path.join(root, dir)),
		});

		return {
			dialect,
			patterns,
			root,
			analysis,
		};
	}

	#forget(document: TextDocument): void {
		const key = document.uri.toString();

		this.#cache.get(key)?.cancel();
		this.#cache.delete(key);
	}

	#invalidate(): void {
		for (const entry of this.#cache.values()) {
			entry.cancel();
		}

		this.#cache.clear();
		this.#emitter.fire();
	}
}

export function parseIgnoreText(fileName: string, text: string): Pattern[] {
	const dialect = getDialect(fileName);

	return parsePatterns(text, {
		dialect,
		// Docker's matcher is case-sensitive everywhere
		ignoreCase: IGNORE_CASE && dialect === "git",
	});
}

/**
 * The directory to analyze for a document, which must be a saved file inside
 * a workspace folder. Walking arbitrary directories (like a home folder) would
 * be far too slow.
 */
function getAnalysisRoot(document: TextDocument): string | undefined {
	if (document.uri.scheme !== "file") {
		return;
	}

	const folder = workspace.getWorkspaceFolder(document.uri);
	if (!folder) {
		return;
	}

	const root = getPatternRoot(document.uri.fsPath);
	if (!root) {
		return;
	}

	const relative = path.relative(folder.uri.fsPath, root);
	if (relative.startsWith("..") || path.isAbsolute(relative)) {
		return;
	}

	return root;
}

export function patternRange(pattern: Pattern): Range {
	return new Range(pattern.line, pattern.start, pattern.line, pattern.end);
}

export function findPatternAt(patterns: Pattern[], position: Position): number {
	return patterns.findIndex(
		(pattern) =>
			pattern.line === position.line &&
			position.character >= pattern.start &&
			position.character <= pattern.end,
	);
}
