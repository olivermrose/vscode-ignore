import path from "node:path";

import { Hover, MarkdownString, Uri } from "vscode";
import type { CancellationToken, HoverProvider, Position, TextDocument } from "vscode";

import { findPatternAt, patternRange } from "../language/analyzer";
import type { IgnoreAnalyzer } from "../language/analyzer";
import type { Pattern } from "../language/pattern";
import { plural } from "../util";

const MAX_LISTED = 10;

export class IgnoreHoverProvider implements HoverProvider {
	public constructor(private readonly analyzer: IgnoreAnalyzer) {}

	public async provideHover(
		document: TextDocument,
		position: Position,
		token: CancellationToken,
	): Promise<Hover | undefined> {
		const { patterns, analysis, root, dialect } = await this.analyzer.get(document, token);

		const index = findPatternAt(patterns, position);
		if (index === -1) {
			return;
		}

		const pattern = patterns[index];
		const markdown = new MarkdownString();
		markdown.appendMarkdown(describePattern(pattern, dialect === "docker"));

		const result = analysis?.patterns[index];

		if (result && root) {
			const total = result.fileCount + result.folderCount;
			const suffix = analysis.truncated ? "+" : "";

			markdown.appendMarkdown(`\n\n**${plural(total, "match", "matches")}${suffix}**`);

			for (const match of result.matches.slice(0, MAX_LISTED)) {
				const uri = Uri.file(path.join(root, match.path));
				const label = match.path + (match.isDirectory ? "/" : "");

				markdown.appendMarkdown(`\n- [${escapeMarkdown(label)}](${uri.toString()})`);
			}

			if (total > MAX_LISTED) {
				markdown.appendMarkdown(`\n- …and ${(total - MAX_LISTED).toLocaleString()} more`);
			}
		}

		return new Hover(markdown, patternRange(pattern));
	}
}

/**
 * Explains in plain English what a pattern matches.
 */
export function describePattern(pattern: Pattern, isDocker: boolean): string {
	const verb = pattern.negated ? "Re-includes" : "Ignores";

	if (!pattern.body) {
		return "Matches nothing";
	}

	const subject = pattern.directoryOnly ? "folders" : isDocker ? "paths" : "files and folders";
	const body = `\`${pattern.body.replaceAll("`", "\\`")}\``;

	let description: string;

	if (pattern.anchored) {
		description = `${verb} ${subject} matching ${body} relative to this file`;
	} else if (pattern.isDynamic) {
		description = `${verb} ${subject} matching ${body} in any folder`;
	} else {
		description = `${verb} ${subject} named ${body} in any folder`;
	}

	if (!pattern.negated) {
		description += ", along with everything inside matched folders";
	}

	return `${description}.`;
}

function escapeMarkdown(text: string): string {
	return text.replace(/[\\`*_{}[\]()#+\-.!|<>]/g, "\\$&");
}
