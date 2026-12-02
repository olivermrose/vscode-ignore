import path from "node:path";

import { LanguageModelTextPart, LanguageModelToolResult, Uri, workspace } from "vscode";
import type {
	LanguageModelTool,
	LanguageModelToolInvocationOptions,
	LanguageModelToolInvocationPrepareOptions,
	PreparedToolInvocation,
} from "vscode";

import { plural } from "../util";
import { describeResult, explainPath } from "../util/explain";
import { exists } from "../util/workspace";

export const TOOL_NAME = "checkIgnoreStatus";

// Keeps a single call from walking an unreasonable number of paths.
const MAX_PATHS = 50;

export interface CheckIgnoreStatusInput {
	paths: string[];
}

/**
 * Lets chat agents ask which ignore files exclude a path, and why.
 */
export class CheckIgnoreStatusTool implements LanguageModelTool<CheckIgnoreStatusInput> {
	public prepareInvocation({
		input,
	}: LanguageModelToolInvocationPrepareOptions<CheckIgnoreStatusInput>): PreparedToolInvocation {
		const paths = input.paths ?? [];

		return {
			invocationMessage:
				paths.length === 1
					? `Checking whether ${paths[0]} is ignored`
					: `Checking whether ${plural(paths.length, "path")} are ignored`,
		};
	}

	public async invoke({
		input,
	}: LanguageModelToolInvocationOptions<CheckIgnoreStatusInput>): Promise<LanguageModelToolResult> {
		const paths = (input.paths ?? []).slice(0, MAX_PATHS);
		const sections: string[] = [];

		if (!paths.length) {
			return textResult("No paths were given. Pass workspace-relative or absolute paths.");
		}

		for (const requested of paths) {
			const uri = await resolvePath(requested);

			if (!uri) {
				sections.push(`${requested}: not inside an open workspace folder.`);
				continue;
			}

			const explanation = await explainPath(uri);
			const display = workspace.asRelativePath(uri, false);
			const missing = (await exists(uri)) ? "" : ", doesn't exist yet, checked as a file";
			const header = `${display} (${explanation.isDirectory ? "folder" : "file"}${missing})`;

			if (!explanation.results) {
				sections.push(`${header}: not inside an open workspace folder.`);
			} else if (!explanation.results.length) {
				sections.push(`${header}: no ignore files apply to this path.`);
			} else {
				const lines = explanation.results.map(
					(result) =>
						`- ${workspace.asRelativePath(result.uri, false)}: ${describeResult(result)}`,
				);

				sections.push([header, ...lines].join("\n"));
			}
		}

		if (input.paths.length > MAX_PATHS) {
			sections.push(`Only the first ${MAX_PATHS} paths were checked.`);
		}

		return textResult(sections.join("\n\n"));
	}
}

function textResult(text: string): LanguageModelToolResult {
	return new LanguageModelToolResult([new LanguageModelTextPart(text)]);
}

/**
 * Resolves an absolute path, a path relative to a workspace folder, or (in multi-root
 * workspaces) a path prefixed with the folder's name, as `asRelativePath` produces.
 */
async function resolvePath(requested: string): Promise<Uri | undefined> {
	const folders = workspace.workspaceFolders ?? [];

	if (path.isAbsolute(requested)) {
		const uri = Uri.file(requested);
		return workspace.getWorkspaceFolder(uri) ? uri : undefined;
	}

	const normalized = requested.replaceAll("\\", "/").replace(/^\.\//, "");
	const [first, ...rest] = normalized.split("/");
	const named = folders.length > 1 ? folders.find((folder) => folder.name === first) : undefined;

	if (named) {
		return Uri.joinPath(named.uri, ...rest);
	}

	const candidates = folders.map((folder) => Uri.joinPath(folder.uri, normalized));

	for (const candidate of candidates) {
		if (await exists(candidate)) {
			return candidate;
		}
	}

	// A path that doesn't exist yet can still be checked ("would this be ignored?")
	return candidates[0];
}
