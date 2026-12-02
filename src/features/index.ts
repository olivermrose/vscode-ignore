import { languages, lm } from "vscode";
import type { Disposable, DocumentSelector } from "vscode";

import type { IgnoreAnalyzer } from "../language/analyzer";
import type { FileTree } from "../language/fileTree";
import { LANGUAGE_ID } from "../util";
import { IgnoreCodeActionProvider } from "./codeActions";
import { IgnoreCodeLensProvider } from "./codeLens";
import { IgnoreCompletionProvider } from "./completions";
import { DiagnosticsController } from "./diagnostics";
import { IgnoreHoverProvider } from "./hover";
import { IgnoreDocumentLinkProvider } from "./links";
import { IgnorePathTransferProvider } from "./pathTransfer";
import { CheckIgnoreStatusTool, TOOL_NAME } from "./tool";

const selector: DocumentSelector = { language: LANGUAGE_ID, scheme: "file" };

export function registerFeatures(tree: FileTree, analyzer: IgnoreAnalyzer): Disposable[] {
	const codeLens = new IgnoreCodeLensProvider(analyzer);
	const diagnostics = new DiagnosticsController(analyzer);
	const pathTransfer = new IgnorePathTransferProvider();

	return [
		codeLens,
		diagnostics,
		languages.registerCodeActionsProvider(
			{ language: LANGUAGE_ID },
			new IgnoreCodeActionProvider(diagnostics),
			IgnoreCodeActionProvider.metadata,
		),
		languages.registerCodeLensProvider(selector, codeLens),
		languages.registerCompletionItemProvider(
			selector,
			new IgnoreCompletionProvider(tree),
			...IgnoreCompletionProvider.triggerCharacters,
		),
		languages.registerDocumentLinkProvider(selector, new IgnoreDocumentLinkProvider(analyzer)),
		languages.registerHoverProvider(selector, new IgnoreHoverProvider(analyzer)),
		languages.registerDocumentDropEditProvider(
			selector,
			pathTransfer,
			IgnorePathTransferProvider.dropMetadata,
		),
		languages.registerDocumentPasteEditProvider(
			selector,
			pathTransfer,
			IgnorePathTransferProvider.pasteMetadata,
		),
		lm.registerTool(TOOL_NAME, new CheckIgnoreStatusTool()),
	];
}
