import path from "node:path";

import { FileType, Range, RelativePattern, Uri, workspace, WorkspaceEdit } from "vscode";
import type { TextDocument, WorkspaceFolder } from "vscode";

import { getDialect, getPatternRoot } from "../language/flavors";

// Empty ignore files created on purpose, which shouldn't trigger the template
// prompt.
export const intentionallyEmpty = new Set<string>();

export async function isDirectory(uri: Uri): Promise<boolean> {
	try {
		return ((await workspace.fs.stat(uri)).type & FileType.Directory) !== 0;
	} catch {
		return false;
	}
}

export async function exists(uri: Uri): Promise<boolean> {
	try {
		await workspace.fs.stat(uri);
		return true;
	} catch {
		return false;
	}
}

export function isInside(parent: string, child: string): boolean {
	const relative = path.relative(parent, child);
	return relative === "" || (!relative.startsWith("..") && !path.isAbsolute(relative));
}

export interface IgnoreFileInfo {
	uri: Uri;

	/**
	 * Directory the file's patterns are relative to.
	 */
	root: string;
}

/**
 * Finds ignore files in a workspace folder whose patterns can apply to all the
 * given paths. Results are ordered nearest-first.
 */
export async function findApplicableIgnoreFiles(
	folder: WorkspaceFolder,
	targets: readonly Uri[],
): Promise<IgnoreFileInfo[]> {
	const found = await workspace.findFiles(
		new RelativePattern(folder, "**/{.*ignore,*.dockerignore}"),
		"**/node_modules/**",
	);

	// Usually hidden by `files.exclude`, so findFiles won't see it
	const exclude = Uri.joinPath(folder.uri, ".git", "info", "exclude");

	if (await exists(exclude)) {
		found.push(exclude);
	}

	const targetPaths = new Set(targets.map((target) => target.fsPath));
	const results: IgnoreFileInfo[] = [];

	for (const uri of found) {
		if (targetPaths.has(uri.fsPath) || getDialect(uri.fsPath) === "none") {
			continue;
		}

		const root = getPatternRoot(uri.fsPath);

		if (!root || !targets.every((target) => isInside(root, target.fsPath))) {
			continue;
		}

		results.push({ uri, root });
	}

	return results.toSorted(
		(a, b) => depth(b.root) - depth(a.root) || a.uri.fsPath.localeCompare(b.uri.fsPath),
	);
}

function depth(dir: string): number {
	return dir.split(path.sep).length;
}

/**
 * Reads a file's text, preferring the open document so unsaved edits are
 * respected.
 */
export async function readText(uri: Uri): Promise<string> {
	const open = workspace.textDocuments.find(
		(document) => document.uri.toString() === uri.toString(),
	);

	if (open) {
		return open.getText();
	}

	return new TextDecoder().decode(await workspace.fs.readFile(uri));
}

/**
 * Appends text to the end of a document, separated from existing content by a
 * newline (`"line"`) or a blank line (`"paragraph"`), then saves it.
 */
export async function appendAndSave(
	document: TextDocument,
	text: string,
	separator: "line" | "paragraph",
): Promise<boolean> {
	const existing = document.getText();
	let prefix = "";

	if (existing.trim()) {
		const trailingNewlines = /(?:\r?\n)*$/.exec(existing)![0].split("\n").length - 1;
		const wanted = separator === "line" ? 1 : 2;

		prefix = "\n".repeat(Math.max(0, wanted - trailingNewlines));
	}

	const edit = new WorkspaceEdit();

	edit.insert(
		document.uri,
		document.positionAt(existing.length),
		`${prefix}${text.replace(/\n*$/, "")}\n`,
	);

	return (await workspace.applyEdit(edit)) && document.save();
}

export async function replaceAndSave(document: TextDocument, text: string): Promise<boolean> {
	const edit = new WorkspaceEdit();

	edit.replace(
		document.uri,
		new Range(
			0,
			0,
			document.lineCount - 1,
			document.lineAt(document.lineCount - 1).text.length,
		),
		text,
	);

	return (await workspace.applyEdit(edit)) && document.save();
}
