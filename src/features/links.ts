import path from "node:path";

import { DocumentLink, Range, Uri } from "vscode";
import type { CancellationToken, DocumentLinkProvider, TextDocument } from "vscode";

import type { IgnoreAnalyzer } from "../language/analyzer";

export class IgnoreDocumentLinkProvider implements DocumentLinkProvider {
	public constructor(private readonly analyzer: IgnoreAnalyzer) {}

	public async provideDocumentLinks(
		document: TextDocument,
		token: CancellationToken,
	): Promise<DocumentLink[]> {
		const { patterns, analysis, root } = await this.analyzer.get(document, token);
		if (!analysis || !root) {
			return [];
		}

		const links: DocumentLink[] = [];

		for (let i = 0; i < patterns.length; i++) {
			const pattern = patterns[i];
			const { matches, fileCount, folderCount } = analysis.patterns[i];

			// Only link when the pattern unambiguously names a single file
			if (pattern.isDynamic || fileCount !== 1 || folderCount !== 0) {
				continue;
			}

			const target = Uri.file(path.join(root, matches[0].path));
			const start = pattern.start + (pattern.negated ? 1 : 0);

			const link = new DocumentLink(
				new Range(pattern.line, start, pattern.line, pattern.end),
				target,
			);

			link.tooltip = matches[0].path;
			links.push(link);
		}

		return links;
	}
}
