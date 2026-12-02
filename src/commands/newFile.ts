import path from "node:path";

import { QuickPickItemKind, ThemeIcon, Uri, window, workspace } from "vscode";
import type { QuickPickItem } from "vscode";

import { flavors } from "../language/flavors";
import { config } from "../util";
import { pickTemplates } from "../util/templates";
import {
	appendAndSave,
	exists,
	intentionallyEmpty,
	isDirectory,
	replaceAndSave,
} from "../util/workspace";

const COMMON = [".gitignore", ".dockerignore", ".npmignore", ".prettierignore", ".vscodeignore"];

export async function newFile(uri?: Uri): Promise<void> {
	const directory = await resolveDirectory(uri);
	if (!directory) {
		return;
	}

	const filename = await pickFilename(directory);
	if (!filename) {
		return;
	}

	const target = Uri.joinPath(directory, filename);
	const template = await pickTemplates({ title: `New ${filename}`, allowEmpty: true });
	if (template === undefined) {
		return;
	}

	if (!(await exists(target))) {
		if (!template) {
			intentionallyEmpty.add(target.toString());
		}

		await workspace.fs.writeFile(target, new TextEncoder().encode(template));
		await window.showTextDocument(target);

		return;
	}

	if (template) {
		let behavior = config.newFileConflictBehavior(target);

		if (behavior === "prompt") {
			const choice = await window.showWarningMessage(
				`${filename} already exists in ${path.basename(directory.fsPath)}. Do you want to append the template to it or replace its contents?`,
				{ modal: true },
				"Append",
				"Overwrite",
			);

			if (!choice) {
				return;
			}
			behavior = choice === "Append" ? "append" : "overwrite";
		}

		const document = await workspace.openTextDocument(target);

		if (behavior === "append") {
			await appendAndSave(document, template, "paragraph");
		} else {
			await replaceAndSave(document, template);
		}
	}

	await window.showTextDocument(target);
}

async function resolveDirectory(uri: Uri | undefined): Promise<Uri | undefined> {
	if (uri) {
		return (await isDirectory(uri)) ? uri : Uri.joinPath(uri, "..");
	}

	const folders = workspace.workspaceFolders;

	if (!folders?.length) {
		void window.showErrorMessage("Open a folder to create an ignore file in it.");
		return;
	}

	const active = window.activeTextEditor?.document.uri;
	const activeFolder = active && workspace.getWorkspaceFolder(active);

	if (folders.length === 1) {
		return folders[0].uri;
	}

	if (activeFolder) {
		return activeFolder.uri;
	}

	return (
		await window.showWorkspaceFolderPick({
			placeHolder: "Select a folder for the new ignore file",
		})
	)?.uri;
}

async function pickFilename(directory: Uri): Promise<string | undefined> {
	const existing = await Promise.all(
		flavors.map((flavor) => exists(Uri.joinPath(directory, flavor.filename))),
	);
	const existingByName = new Map(flavors.map((flavor, i) => [flavor.filename, existing[i]]));

	function toItem(filename: string, name: string): QuickPickItem {
		return {
			label: filename,
			description: name,
			// Shows the file icon theme's icon for each kind of ignore file
			resourceUri: Uri.joinPath(directory, filename),
			iconPath: ThemeIcon.File,
			detail: existingByName.get(filename)
				? "$(check) Already exists in this folder"
				: undefined,
		};
	}

	const common = COMMON.map((filename) =>
		flavors.find((flavor) => flavor.filename === filename)!,
	);

	const rest = flavors
		.filter((flavor) => !COMMON.includes(flavor.filename))
		.toSorted((a, b) => a.filename.localeCompare(b.filename));

	const items: QuickPickItem[] = [
		{ label: "Common", kind: QuickPickItemKind.Separator },
		...common.map((flavor) => toItem(flavor.filename, flavor.name)),
		{ label: "All", kind: QuickPickItemKind.Separator },
		...rest.map((flavor) => toItem(flavor.filename, flavor.name)),
	];

	const selected = await window.showQuickPick(items, {
		title: "New Ignore File",
		placeHolder: `Select a file to create in ${path.basename(directory.fsPath)}`,
		matchOnDescription: true,
	});

	return selected?.label;
}
