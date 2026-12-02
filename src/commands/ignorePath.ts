import path from "node:path";

import { ThemeIcon, Uri, window, workspace } from "vscode";
import type { QuickPickItem } from "vscode";

import { checkPath } from "../language/analyze";
import { parseIgnoreText } from "../language/analyzer";
import { getDialect } from "../language/flavors";
import { pathToPattern } from "../language/pattern";
import { plural } from "../util";
import { appendAndSave, findApplicableIgnoreFiles, isDirectory, readText } from "../util/workspace";
import type { IgnoreFileInfo } from "../util/workspace";

interface Target {
	uri: Uri;
	isDirectory: boolean;
}

/**
 * Adds the selected paths to an ignore file. Receives the clicked resource and, when
 * several are selected in the explorer, the full selection.
 */
export async function ignorePath(uri?: Uri, selection?: Uri[]): Promise<void> {
	const uris = selection?.length ? selection : uri ? [uri] : [];

	if (!uris.length && window.activeTextEditor) {
		uris.push(window.activeTextEditor.document.uri);
	}

	if (!uris.length) {
		void window.showErrorMessage("Select a file or folder to ignore.");
		return;
	}

	const folder = workspace.getWorkspaceFolder(uris[0]);

	if (!folder || uris.some((other) => workspace.getWorkspaceFolder(other) !== folder)) {
		void window.showErrorMessage(
			"Paths must be inside the same workspace folder to be ignored.",
		);
		return;
	}

	const targets: Target[] = await Promise.all(
		uris.map(async (target) => ({ uri: target, isDirectory: await isDirectory(target) })),
	);

	const candidates = await findApplicableIgnoreFiles(folder, uris);
	let chosen: IgnoreFileInfo[];

	if (!candidates.length) {
		const gitignore = Uri.joinPath(folder.uri, ".gitignore");
		const create = await window.showInformationMessage(
			`No ignore file applies to ${uris.length === 1 ? "this path" : "these paths"}. Create a .gitignore in ${folder.name}?`,
			"Create .gitignore",
		);

		if (!create) {
			return;
		}

		await workspace.fs.writeFile(gitignore, new Uint8Array());

		chosen = [
			{
				uri: gitignore,
				root: folder.uri.fsPath,
			},
		];
	} else if (candidates.length === 1) {
		chosen = candidates;
	} else {
		const items = candidates.map((candidate) => ({
			label: path.basename(candidate.uri.fsPath),
			description: workspace.asRelativePath(candidate.uri, false),
			// Shows the file icon theme's icon for each ignore file
			resourceUri: candidate.uri,
			iconPath: ThemeIcon.File,
			candidate,
		})) satisfies (QuickPickItem & { candidate: IgnoreFileInfo })[];

		const picked = await window.showQuickPick(items, {
			title: "Add to Ignore File",
			placeHolder: "Select the ignore files to add to",
			canPickMany: true,
			matchOnDescription: true,
		});

		if (!picked?.length) {
			return;
		}
		chosen = picked.map((item) => item.candidate);
	}

	const summary: string[] = [];

	for (const file of chosen) {
		const dialect = getDialect(file.uri.fsPath);
		const patterns = parseIgnoreText(file.uri.fsPath, await readText(file.uri));
		const lines: string[] = [];

		let alreadyIgnored = 0;
		let isRoot = false;

		for (const target of targets) {
			const relPath = toPosix(path.relative(file.root, target.uri.fsPath));

			// The folder containing the ignore file can't be expressed as a pattern in it
			if (!relPath) {
				isRoot = true;
				continue;
			}

			if (
				dialect !== "none" &&
				checkPath(patterns, dialect, relPath, target.isDirectory).ignored
			) {
				alreadyIgnored++;
				continue;
			}

			lines.push(pathToPattern(relPath, target.isDirectory, dialect));
		}

		const name = path.basename(file.uri.fsPath);

		if (lines.length) {
			const document = await workspace.openTextDocument(file.uri);

			if (await appendAndSave(document, lines.join("\n"), "line")) {
				summary.push(`Added ${plural(lines.length, "path")} to ${name}`);
			} else {
				void window.showErrorMessage(`Couldn't save ${name}.`);
			}
		}

		if (isRoot) {
			void window.showWarningMessage(
				`${name} can't ignore the folder it's in. Use an ignore file in a parent folder instead.`,
			);
		}

		if (alreadyIgnored) {
			summary.push(
				`${plural(alreadyIgnored, "path was", "paths were")} already ignored by ${name}`,
			);
		}
	}

	if (summary.length) {
		window.setStatusBarMessage(summary.join("; "), 5_000);
	}
}

function toPosix(relPath: string): string {
	return relPath.split(path.sep).join("/");
}
