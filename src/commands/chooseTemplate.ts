import path from "node:path";

import { window, workspace } from "vscode";
import type { Uri } from "vscode";

import { isIgnoreDocument } from "../util";
import { pickTemplates } from "../util/templates";
import { appendAndSave } from "../util/workspace";

export async function chooseTemplate(uri?: Uri): Promise<void> {
	const document = uri
		? await workspace.openTextDocument(uri)
		: window.activeTextEditor?.document;

	if (!document || !isIgnoreDocument(document)) {
		void window.showErrorMessage("Open an ignore file to add a template to it.");
		return;
	}

	const template = await pickTemplates({
		title: `Add Templates to ${path.basename(document.fileName)}`,
	});
	if (!template) {
		return;
	}

	await appendAndSave(document, template, "paragraph");
}
