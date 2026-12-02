import path from "node:path";

import { CompletionItem, CompletionItemKind, Range, workspace } from "vscode";
import type { CancellationToken, CompletionItemProvider, Position, TextDocument } from "vscode";

import type { FileTree } from "../language/fileTree";
import { getPatternRoot } from "../language/flavors";
import { escapePattern } from "../language/pattern";

const TRIGGER_SUGGEST = { title: "", command: "editor.action.triggerSuggest" };
const MAX_EXTENSION_SCAN = 5_000;

export class IgnoreCompletionProvider implements CompletionItemProvider {
	public static readonly triggerCharacters = ["/", "!", ".", "*"];

	public constructor(private readonly tree: FileTree) {}

	public async provideCompletionItems(
		document: TextDocument,
		position: Position,
		token: CancellationToken,
	): Promise<CompletionItem[]> {
		const before = document.lineAt(position.line).text.slice(0, position.character);
		const indent = before.search(/\S/);
		const prefix = indent === -1 ? "" : before.slice(indent);

		if (prefix.startsWith("#")) {
			return [];
		}

		const root = getPatternRoot(document.uri.fsPath);
		if (!root || document.uri.scheme !== "file") {
			return [];
		}

		let bodyStart = indent === -1 ? position.character : indent;
		let body = prefix;

		for (const operator of ["!", "/"]) {
			if (body.startsWith(operator)) {
				body = body.slice(1);
				bodyStart++;
			}
		}

		const lastSlash = body.lastIndexOf("/");
		const directory = body.slice(0, lastSlash + 1);
		const segment = body.slice(lastSlash + 1);
		const segmentStart = bodyStart + lastSlash + 1;

		if (/[*?[]/.test(directory)) {
			return [];
		}

		if (segment.startsWith("*.")) {
			const range = new Range(
				position.line,
				segmentStart + 2,
				position.line,
				position.character,
			);

			return this.#extensionCompletions(range, token);
		}

		const items: CompletionItem[] = [];

		if (!prefix) {
			const negate = new CompletionItem("!", CompletionItemKind.Operator);
			negate.detail = "Re-include paths excluded by an earlier pattern";
			negate.command = TRIGGER_SUGGEST;

			items.push(negate);
		}

		const target = path.join(root, ...directory.split("/").filter(Boolean).map(unescape));
		const entries = (await this.tree.read(target)) ?? [];
		const range = new Range(position.line, segmentStart, position.line, position.character);

		for (const entry of entries) {
			if (entry.name === ".git" || path.join(target, entry.name) === document.uri.fsPath) {
				continue;
			}

			const suffix = entry.isDirectory ? "/" : "";
			const item = new CompletionItem(
				entry.name + suffix,
				entry.isDirectory ? CompletionItemKind.Folder : CompletionItemKind.File,
			);

			item.range = range;
			item.insertText = escapePattern(entry.name) + suffix;
			item.filterText = item.insertText;
			item.sortText = `${entry.isDirectory ? 0 : 1}_${entry.name}`;

			if (entry.isDirectory) {
				item.command = TRIGGER_SUGGEST;
			}

			items.push(item);
		}

		return items;
	}

	async #extensionCompletions(range: Range, token: CancellationToken): Promise<CompletionItem[]> {
		const files = await workspace.findFiles("**/*.*", undefined, MAX_EXTENSION_SCAN, token);
		const counts = new Map<string, number>();

		for (const file of files) {
			const extension = path.extname(file.fsPath).slice(1);

			if (extension) {
				counts.set(extension, (counts.get(extension) ?? 0) + 1);
			}
		}

		return [...counts].map(([extension, count]) => {
			const item = new CompletionItem(extension, CompletionItemKind.Constant);

			item.range = range;
			item.insertText = escapePattern(extension);
			item.detail = `${count.toLocaleString()} in workspace`;
			// Most common extensions first
			item.sortText = String(MAX_EXTENSION_SCAN - count).padStart(5, "0");

			return item;
		});
	}
}

function unescape(segment: string): string {
	return segment.replace(/\\(.)/g, "$1");
}
