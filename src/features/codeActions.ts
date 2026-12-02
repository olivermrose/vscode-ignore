import { CodeAction, CodeActionKind, languages, WorkspaceEdit } from "vscode";
import type { CodeActionProvider, Diagnostic, TextDocument } from "vscode";

import { DIAGNOSTIC_SOURCE, DiagnosticCode, REMOVABLE_CODES } from "./diagnostics";
import type { DiagnosticsController } from "./diagnostics";

const NOUNS: Record<string, string> = {
	[DiagnosticCode.CoveredPattern]: "covered",
	[DiagnosticCode.DuplicatePattern]: "duplicate",
	[DiagnosticCode.UnusedPattern]: "unused",
};

export class IgnoreCodeActionProvider implements CodeActionProvider {
	public static readonly metadata = {
		providedCodeActionKinds: [CodeActionKind.QuickFix],
	};

	public constructor(private readonly diagnostics: DiagnosticsController) {}

	public provideCodeActions(
		document: TextDocument,
		_range: unknown,
		context: { diagnostics: readonly Diagnostic[] },
	): CodeAction[] {
		// Line-based deletions from stale diagnostics could remove the wrong lines
		if (!this.diagnostics.isCurrent(document)) {
			return [];
		}

		const actions: CodeAction[] = [];
		const offeredBulk = new Set<string>();

		for (const diagnostic of context.diagnostics.filter(isRemovable)) {
			const code = diagnostic.code as string;
			const noun = NOUNS[code];

			const action = new CodeAction(`Remove ${noun} pattern`, CodeActionKind.QuickFix);
			action.diagnostics = [diagnostic];
			action.isPreferred = true;
			action.edit = removeLines(document, [diagnostic]);
			actions.push(action);

			if (offeredBulk.has(code)) {
				continue;
			}
			offeredBulk.add(code);

			const all = languages
				.getDiagnostics(document.uri)
				.filter((other) => isRemovable(other) && other.code === code);

			if (all.length > 1) {
				const bulk = new CodeAction(
					`Remove all ${all.length} ${noun} patterns`,
					CodeActionKind.QuickFix,
				);

				bulk.diagnostics = all;
				bulk.edit = removeLines(document, all);

				actions.push(bulk);
			}
		}

		return actions;
	}
}

function isRemovable(diagnostic: Diagnostic): boolean {
	return (
		diagnostic.source === DIAGNOSTIC_SOURCE && REMOVABLE_CODES.has(diagnostic.code as string)
	);
}

function removeLines(document: TextDocument, diagnostics: Diagnostic[]): WorkspaceEdit {
	const edit = new WorkspaceEdit();
	const lines = new Set(diagnostics.map((diagnostic) => diagnostic.range.start.line));

	for (const line of lines) {
		edit.delete(document.uri, document.lineAt(line).rangeIncludingLineBreak);
	}

	return edit;
}
