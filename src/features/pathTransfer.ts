import path from "node:path";

import { DocumentDropEdit, DocumentDropOrPasteEditKind, DocumentPasteEdit, Uri } from "vscode";
import type {
	CancellationToken,
	DataTransfer,
	DocumentDropEditProvider,
	DocumentPasteEditContext,
	DocumentPasteEditProvider,
	Position,
	Range,
	TextDocument,
} from "vscode";

import { getDialect, getPatternRoot } from "../language/flavors";
import { pathToPattern } from "../language/pattern";
import { isDirectory, isInside } from "../util/workspace";

const URI_LIST = "text/uri-list";
const TITLE = "Insert as Ignore Patterns";

/**
 * Turns files dropped from the Explorer, or copied there and pasted, into anchored
 * patterns relative to the ignore file.
 */
export class IgnorePathTransferProvider
	implements DocumentDropEditProvider, DocumentPasteEditProvider
{
	static readonly kind = DocumentDropOrPasteEditKind.Empty.append("ignore", "pattern");

	static readonly dropMetadata = {
		providedDropEditKinds: [IgnorePathTransferProvider.kind],
		dropMimeTypes: [URI_LIST],
	};

	static readonly pasteMetadata = {
		providedPasteEditKinds: [IgnorePathTransferProvider.kind],
		pasteMimeTypes: [URI_LIST],
	};

	async provideDocumentDropEdits(
		document: TextDocument,
		position: Position,
		dataTransfer: DataTransfer,
		token: CancellationToken,
	): Promise<DocumentDropEdit | undefined> {
		const text = await this.patternText(document, position, dataTransfer, token);
		return text === undefined
			? undefined
			: new DocumentDropEdit(text, TITLE, IgnorePathTransferProvider.kind);
	}

	async provideDocumentPasteEdits(
		document: TextDocument,
		ranges: readonly Range[],
		dataTransfer: DataTransfer,
		_context: DocumentPasteEditContext,
		token: CancellationToken,
	): Promise<DocumentPasteEdit[] | undefined> {
		const text = await this.patternText(document, ranges[0].start, dataTransfer, token);
		return text === undefined
			? undefined
			: [new DocumentPasteEdit(text, TITLE, IgnorePathTransferProvider.kind)];
	}

	private async patternText(
		document: TextDocument,
		position: Position,
		dataTransfer: DataTransfer,
		token: CancellationToken,
	): Promise<string | undefined> {
		const root = getPatternRoot(document.uri.fsPath);
		const dialect = getDialect(document.uri.fsPath);
		const list = await dataTransfer.get(URI_LIST)?.asString();

		if (!root || dialect === "none" || !list || token.isCancellationRequested) {
			return;
		}

		const uris = list
			.split(/\r?\n/)
			.map((line) => line.trim())
			.filter((line) => line && !line.startsWith("#"))
			.map((line) => Uri.parse(line))
			.filter((uri) => uri.scheme === "file");

		const lines: string[] = [];

		for (const uri of uris) {
			const relPath = path.relative(root, uri.fsPath).split(path.sep).join("/");

			// Paths outside the ignore file's directory (or the directory itself) can't be
			// expressed as patterns in it
			if (!relPath || !isInside(root, uri.fsPath)) {
				continue;
			}

			lines.push(pathToPattern(relPath, await isDirectory(uri), dialect));
		}

		if (!lines.length) {
			return;
		}

		// Keep each pattern on its own line when dropped into the middle of one
		const before = document.lineAt(position.line).text.slice(0, position.character);
		const after = document.lineAt(position.line).text.slice(position.character);

		return `${before.trim() ? "\n" : ""}${lines.join("\n")}${after.trim() ? "\n" : ""}`;
	}
}
