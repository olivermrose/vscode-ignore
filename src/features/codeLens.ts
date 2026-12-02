import path from "node:path";

import { CodeLens, EventEmitter, Location, Position, Uri, workspace } from "vscode";
import type { CancellationToken, CodeLensProvider, Disposable, Event, TextDocument } from "vscode";

import { patternRange } from "../language/analyzer";
import type { IgnoreAnalyzer } from "../language/analyzer";
import { config, plural } from "../util";

export class IgnoreCodeLensProvider implements CodeLensProvider, Disposable {
	readonly #emitter = new EventEmitter<void>();
	readonly #subscriptions: Disposable[];

	public readonly onDidChangeCodeLenses: Event<void> = this.#emitter.event;

	public constructor(private readonly analyzer: IgnoreAnalyzer) {
		this.#subscriptions = [
			analyzer.onDidChange(() => this.#emitter.fire()),
			workspace.onDidChangeConfiguration((event) => {
				if (event.affectsConfiguration("ignore.codeLensMatches")) {
					this.#emitter.fire();
				}
			}),
		];
	}

	public async provideCodeLenses(
		document: TextDocument,
		token: CancellationToken,
	): Promise<CodeLens[]> {
		if (!config.codeLensMatches(document.uri)) {
			return [];
		}

		const { patterns, analysis, root } = await this.analyzer.get(document, token);
		if (!analysis || !root) {
			return [];
		}

		const lenses: CodeLens[] = [];
		const suffix = analysis.truncated ? "+" : "";

		for (let i = 0; i < patterns.length; i++) {
			const pattern = patterns[i];
			const { matches, fileCount, folderCount } = analysis.patterns[i];
			const range = patternRange(pattern);

			const parts: string[] = [];

			if (folderCount) {
				parts.push(plural(folderCount, "folder") + suffix);
			}

			if (fileCount) {
				parts.push(plural(fileCount, "file") + suffix);
			}

			const title = parts.join(", ") || `no matches${suffix ? " found" : ""}`;

			const files = matches.filter((match) => !match.isDirectory);
			const folders = matches.filter((match) => match.isDirectory);

			if (files.length) {
				lenses.push(
					new CodeLens(range, {
						title,
						tooltip: "Show matching files",
						command: "editor.action.peekLocations",
						arguments: [
							document.uri,
							range.start,
							files.map(
								(match) =>
									new Location(
										Uri.file(path.join(root, match.path)),
										new Position(0, 0),
									),
							),
							"peek",
						],
					}),
				);
			} else if (folders.length === 1) {
				lenses.push(
					new CodeLens(range, {
						title,
						tooltip: "Reveal in Explorer",
						command: "revealInExplorer",
						arguments: [Uri.file(path.join(root, folders[0].path))],
					}),
				);
			} else {
				lenses.push(new CodeLens(range, { title, command: "" }));
			}
		}

		return lenses;
	}

	public dispose(): void {
		this.#emitter.dispose();

		for (const subscription of this.#subscriptions) {
			subscription.dispose();
		}
	}
}
