import path from "node:path";

import { commands, ConfigurationTarget, window, workspace } from "vscode";
import type { ExtensionContext, TextEditor } from "vscode";

import { registerCommands } from "./commands";
import { registerFeatures } from "./features";
import { IgnoreAnalyzer } from "./language/analyzer";
import { FileTree } from "./language/fileTree";
import { config, isIgnoreDocument } from "./util";
import { initTemplates } from "./util/templates";
import { intentionallyEmpty } from "./util/workspace";

export function activate(context: ExtensionContext): void {
	initTemplates(context);

	const tree = new FileTree();
	const analyzer = new IgnoreAnalyzer(tree);

	context.subscriptions.push(
		tree,
		analyzer,
		...registerFeatures(tree, analyzer),
		...registerCommands(),
		window.onDidChangeActiveTextEditor(promptForTemplate),
	);

	void promptForTemplate(window.activeTextEditor);
}

// Files already prompted for this session, so switching tabs doesn't nag.
const prompted = new Set<string>();

async function promptForTemplate(editor: TextEditor | undefined): Promise<void> {
	if (!editor) {
		return;
	}

	const { document } = editor;
	const key = document.uri.toString();

	if (
		!isIgnoreDocument(document) ||
		document.uri.scheme !== "file" ||
		document.getText().trim() ||
		prompted.has(key) ||
		intentionallyEmpty.has(key) ||
		!config.promptOnEmptyFile(document.uri)
	) {
		return;
	}

	prompted.add(key);

	const response = await window.showInformationMessage(
		`${path.basename(document.fileName)} is empty. Do you want to start from a template?`,
		"Choose Templates",
		"Don't Ask Again",
	);

	if (response === "Choose Templates") {
		await commands.executeCommand("ignore.chooseTemplate", document.uri);
	} else if (response === "Don't Ask Again") {
		await workspace
			.getConfiguration("ignore")
			.update("promptOnEmptyFile", false, ConfigurationTarget.Global);
	}
}
