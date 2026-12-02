import path from "node:path";

import { workspace } from "vscode";
import type { Uri } from "vscode";

import { checkPath } from "../language/analyze";
import type { PathStatus } from "../language/analyze";
import { parseIgnoreText } from "../language/analyzer";
import { getDialect } from "../language/flavors";
import type { Pattern } from "../language/pattern";
import { findApplicableIgnoreFiles, isDirectory, readText } from "./workspace";

export interface IgnoreFileResult {
	uri: Uri;
	status: PathStatus;
	/**
	 * The pattern that decided the outcome, if any matched.
	 */
	pattern?: Pattern;
}

export interface PathExplanation {
	uri: Uri;
	isDirectory: boolean;
	/**
	 * Results for each applicable ignore file, nearest first. Empty when no ignore file
	 * applies, and `undefined` when the path isn't inside a workspace folder.
	 */
	results?: IgnoreFileResult[];
}

/**
 * Checks a path against every ignore file that can apply to it.
 */
export async function explainPath(uri: Uri): Promise<PathExplanation> {
	const folder = workspace.getWorkspaceFolder(uri);
	const targetIsDirectory = await isDirectory(uri);

	if (!folder) {
		return { uri, isDirectory: targetIsDirectory };
	}

	const results: IgnoreFileResult[] = [];

	for (const file of await findApplicableIgnoreFiles(folder, [uri])) {
		const dialect = getDialect(file.uri.fsPath);
		if (dialect === "none") {
			continue;
		}

		const patterns = parseIgnoreText(file.uri.fsPath, await readText(file.uri));
		const relPath = path.relative(file.root, uri.fsPath).split(path.sep).join("/");
		const status = checkPath(patterns, dialect, relPath, targetIsDirectory);

		results.push({
			uri: file.uri,
			status,
			pattern: status.pattern === undefined ? undefined : patterns[status.pattern],
		});
	}

	return { uri, isDirectory: targetIsDirectory, results };
}

/**
 * A one-line description of a result, e.g. "Ignored by line 3: build/".
 */
export function describeResult({ status, pattern }: IgnoreFileResult): string {
	if (!pattern) {
		return "Not matched by any pattern";
	}

	const location = `line ${pattern.line + 1}: ${pattern.text}`;

	if (status.via) {
		const outcome = status.ignored ? "Ignored because" : "Re-included because";
		return `${outcome} ${status.via}/ matches ${location}`;
	}

	return `${status.ignored ? "Ignored" : "Re-included"} by ${location}`;
}
