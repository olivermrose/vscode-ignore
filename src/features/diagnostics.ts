import {
	CancellationError,
	Diagnostic,
	DiagnosticRelatedInformation,
	DiagnosticTag,
	languages,
	Location,
	window,
	workspace,
} from "vscode";
import type { DiagnosticSeverity, Disposable, TextDocument } from "vscode";

import { findDuplicates } from "../language/analyze";
import { patternRange } from "../language/analyzer";
import type { DocumentAnalysis, IgnoreAnalyzer } from "../language/analyzer";
import { config, isIgnoreDocument } from "../util";
import type { LintRule } from "../util";

export enum DiagnosticCode {
	CoveredPattern = "covered-pattern",
	DuplicatePattern = "duplicate-pattern",
	IneffectiveNegation = "ineffective-negation",
	UnusedPattern = "unused-pattern",
}

/**
 * Diagnostics that are fixed by deleting the pattern.
 */
export const REMOVABLE_CODES: ReadonlySet<string> = new Set([
	DiagnosticCode.CoveredPattern,
	DiagnosticCode.DuplicatePattern,
	DiagnosticCode.UnusedPattern,
]);

export const DIAGNOSTIC_SOURCE = "ignore";

const DEBOUNCE_MS = 250;

export class DiagnosticsController implements Disposable {
	readonly #collection = languages.createDiagnosticCollection(DIAGNOSTIC_SOURCE);
	readonly #timers = new Map<string, ReturnType<typeof setTimeout>>();

	/**
	 * The document version each published set of diagnostics was computed for.
	 */
	readonly #versions = new Map<string, number>();
	readonly #subscriptions: Disposable[];

	public constructor(private readonly analyzer: IgnoreAnalyzer) {
		this.#subscriptions = [
			workspace.onDidOpenTextDocument((document) => this.#schedule(document, 0)),
			workspace.onDidChangeTextDocument((event) => this.#schedule(event.document)),
			workspace.onDidCloseTextDocument((document) => this.#clear(document)),
			workspace.onDidChangeConfiguration((event) => {
				if (event.affectsConfiguration("ignore.lint")) {
					this.#refreshAll();
				}
			}),
			analyzer.onDidChange(() => this.#refreshAll()),
		];

		this.#refreshAll();
	}

	/**
	 * Whether the document's diagnostics reflect its current text. They lag edits by the
	 * debounce delay, during which their ranges may point at the wrong lines.
	 */
	public isCurrent(document: TextDocument): boolean {
		return this.#versions.get(document.uri.toString()) === document.version;
	}

	#refreshAll(): void {
		for (const document of workspace.textDocuments) {
			this.#schedule(document, 0);
		}
	}

	#schedule(document: TextDocument, delay = DEBOUNCE_MS): void {
		if (!isIgnoreDocument(document)) {
			// Handles a document switching away from the ignore language
			this.#clear(document);
			return;
		}

		const key = document.uri.toString();
		clearTimeout(this.#timers.get(key));

		this.#timers.set(
			key,
			setTimeout(() => {
				this.#timers.delete(key);
				void this.#update(document);
			}, delay),
		);
	}

	async #update(document: TextDocument): Promise<void> {
		const version = document.version;
		let result: DocumentAnalysis;

		try {
			result = await this.analyzer.get(document);
		} catch (error) {
			// Cancellation comes from a newer edit or file change, which reschedules anyway
			if (!(error instanceof CancellationError)) {
				reportAnalysisError(error);
			}
			return;
		}

		// A newer edit has already scheduled another update
		if (document.isClosed || document.version !== version) {
			return;
		}

		this.#collection.set(document.uri, computeDiagnostics(document, result));
		this.#versions.set(document.uri.toString(), version);
	}

	#clear(document: TextDocument): void {
		const key = document.uri.toString();
		clearTimeout(this.#timers.get(key));
		this.#timers.delete(key);
		this.#versions.delete(key);
		this.#collection.delete(document.uri);
	}

	public dispose(): void {
		for (const timer of this.#timers.values()) {
			clearTimeout(timer);
		}

		for (const subscription of this.#subscriptions) {
			subscription.dispose();
		}

		this.#collection.dispose();
	}
}

export function computeDiagnostics(document: TextDocument, result: DocumentAnalysis): Diagnostic[] {
	const { patterns, analysis } = result;
	const diagnostics: Diagnostic[] = [];

	function severity(rule: LintRule): DiagnosticSeverity | undefined {
		return config.lintSeverity(rule, document.uri);
	}

	function related(index: number, message: string): DiagnosticRelatedInformation[] {
		return [
			new DiagnosticRelatedInformation(
				new Location(document.uri, patternRange(patterns[index])),
				message,
			),
		];
	}

	function push(
		index: number,
		code: DiagnosticCode,
		level: DiagnosticSeverity,
		message: string,
		extra: Partial<Diagnostic> = {},
	): void {
		const diagnostic = new Diagnostic(patternRange(patterns[index]), message, level);
		diagnostic.code = code;
		diagnostic.source = DIAGNOSTIC_SOURCE;
		Object.assign(diagnostic, extra);
		diagnostics.push(diagnostic);
	}

	const duplicates = findDuplicates(patterns);
	const duplicateSeverity = severity("duplicatePatterns");

	if (duplicateSeverity !== undefined) {
		for (const [i, first] of duplicates) {
			push(
				i,
				DiagnosticCode.DuplicatePattern,
				duplicateSeverity,
				`'${patterns[i].text}' is already defined on line ${patterns[first].line + 1}`,
				{
					tags: [DiagnosticTag.Unnecessary],
					relatedInformation: related(first, "First definition"),
				},
			);
		}
	}

	if (!analysis) {
		return diagnostics;
	}

	const coveredSeverity = severity("coveredPatterns");
	const negationSeverity = severity("ineffectiveNegations");

	// Unused/covered need the whole tree; with a partial walk they'd be guesses
	const unusedSeverity = analysis.truncated ? undefined : severity("unusedPatterns");

	for (let i = 0; i < patterns.length; i++) {
		const pattern = patterns[i];
		const { coveredBy, blockedBy, blockedDirectory, fileCount, folderCount } =
			analysis.patterns[i];

		if (blockedBy !== undefined) {
			if (negationSeverity !== undefined) {
				push(
					i,
					DiagnosticCode.IneffectiveNegation,
					negationSeverity,
					`'${pattern.text}' has no effect because '${blockedDirectory}/' is excluded by '${patterns[blockedBy].text}' (line ${patterns[blockedBy].line + 1}), and git can't re-include paths inside an excluded directory`,
					{ relatedInformation: related(blockedBy, "Excludes the parent directory") },
				);
			}

			continue;
		}

		if (duplicates.has(i)) {
			continue;
		}

		if (coveredBy !== undefined && !analysis.truncated) {
			if (coveredSeverity === undefined) {
				continue;
			}

			if (coveredBy === null) {
				push(
					i,
					DiagnosticCode.CoveredPattern,
					coveredSeverity,
					`'${pattern.text}' has no effect because nothing it matches is ignored`,
					{ tags: [DiagnosticTag.Unnecessary] },
				);
			} else {
				const coverer = patterns[coveredBy];

				push(
					i,
					DiagnosticCode.CoveredPattern,
					coveredSeverity,
					`'${pattern.text}' is covered by '${coverer.text}' (line ${coverer.line + 1})`,
					{
						tags: [DiagnosticTag.Unnecessary],
						relatedInformation: related(coveredBy, "Covering pattern"),
					},
				);
			}

			continue;
		}

		if (unusedSeverity !== undefined && !fileCount && !folderCount && pattern.body) {
			push(
				i,
				DiagnosticCode.UnusedPattern,
				unusedSeverity,
				`'${pattern.text}' doesn't match anything`,
				{
					tags: [DiagnosticTag.Unnecessary],
				},
			);
		}
	}

	return diagnostics;
}

// Shown once if analysis fails unexpectedly, rather than on every keystroke.
let reportedError = false;

export function reportAnalysisError(error: unknown): void {
	if (reportedError) {
		return;
	}
	reportedError = true;

	void window.showErrorMessage(`Ignore: failed to analyze file (${String(error)})`);
}
