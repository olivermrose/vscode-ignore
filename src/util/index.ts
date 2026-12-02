import type { TextDocument } from "vscode";

export * from "./config";

export const LANGUAGE_ID = "ignore";

export function isIgnoreDocument(document: TextDocument): boolean {
	return document.languageId === LANGUAGE_ID;
}

export function plural(count: number, singular: string, pluralForm = `${singular}s`): string {
	return `${count.toLocaleString()} ${count === 1 ? singular : pluralForm}`;
}
