import path from "node:path";

import { Range, Selection, ThemeIcon, window, workspace } from "vscode";
import type { QuickPickItem, Uri } from "vscode";

import { describeResult, explainPath } from "../util/explain";

interface ResultItem extends QuickPickItem {
	uri: Uri;
	range?: Range;
}

/**
 * Shows which ignore files exclude a path and which pattern is responsible,
 * similar to `git check-ignore -v`.
 */
export async function checkPath(uri?: Uri): Promise<void> {
	uri ??= window.activeTextEditor?.document.uri;

	if (!uri) {
		void window.showErrorMessage("Select a file or folder to check.");
		return;
	}

	const { results } = await explainPath(uri);
	const displayPath = workspace.asRelativePath(uri, false);

	if (!results) {
		void window.showErrorMessage("Only paths inside a workspace folder can be checked.");
		return;
	}

	if (!results.length) {
		void window.showInformationMessage(`No ignore files apply to ${displayPath}.`);
		return;
	}

	const items: ResultItem[] = results.map((result) => ({
		label: path.basename(result.uri.fsPath),
		description: workspace.asRelativePath(result.uri, false),
		detail: describeResult(result),
		iconPath: new ThemeIcon(result.status.ignored ? "eye-closed" : "eye"),
		uri: result.uri,
		range:
			result.pattern &&
			new Range(
				result.pattern.line,
				result.pattern.start,
				result.pattern.line,
				result.pattern.end,
			),
	}));

	const selected = await window.showQuickPick(items, {
		title: `Ignore Status: ${displayPath}`,
		placeHolder: "Select a result to go to the matching pattern",
		matchOnDescription: true,
		matchOnDetail: true,
	});

	if (!selected) {
		return;
	}

	const editor = await window.showTextDocument(selected.uri);

	if (selected.range) {
		editor.selection = new Selection(selected.range.start, selected.range.end);
		editor.revealRange(selected.range);
	}
}
