import { DiagnosticSeverity, workspace } from "vscode";
import type { ConfigurationScope } from "vscode";

export type LintSeverity = "off" | "hint" | "info" | "warn" | "error";
export type LintRule =
	| "coveredPatterns"
	| "duplicatePatterns"
	| "ineffectiveNegations"
	| "unusedPatterns";
export type ConflictBehavior = "append" | "overwrite" | "prompt";

const LINT_DEFAULTS: Record<LintRule, LintSeverity> = {
	coveredPatterns: "warn",
	duplicatePatterns: "warn",
	ineffectiveNegations: "warn",
	unusedPatterns: "off",
};

function section(scope?: ConfigurationScope) {
	return workspace.getConfiguration("ignore", scope);
}

export const config = {
	codeLensMatches(scope?: ConfigurationScope): boolean {
		return section(scope).get("codeLensMatches", true);
	},
	newFileConflictBehavior(scope?: ConfigurationScope): ConflictBehavior {
		return section(scope).get("newFileConflictBehavior", "prompt");
	},
	promptOnEmptyFile(scope?: ConfigurationScope): boolean {
		return section(scope).get("promptOnEmptyFile", true);
	},
	lintSeverity(rule: LintRule, scope?: ConfigurationScope): DiagnosticSeverity | undefined {
		const level = section(scope).get<LintSeverity>(`lint.${rule}`, LINT_DEFAULTS[rule]);
		return toDiagnosticSeverity(level);
	},
};

function toDiagnosticSeverity(level: LintSeverity): DiagnosticSeverity | undefined {
	switch (level) {
		case "hint":
			return DiagnosticSeverity.Hint;
		case "info":
			return DiagnosticSeverity.Information;
		case "warn":
			return DiagnosticSeverity.Warning;
		case "error":
			return DiagnosticSeverity.Error;
		default:
			return undefined;
	}
}
