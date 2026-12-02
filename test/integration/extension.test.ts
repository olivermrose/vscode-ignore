import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

import * as vscode from "vscode";

const folder = vscode.workspace.workspaceFolders![0].uri;
const gitignore = vscode.Uri.joinPath(folder, ".gitignore");

async function waitFor<T>(
	description: string,
	read: () => T | Promise<T>,
	isDone: (value: T) => boolean,
	timeout = 10_000,
): Promise<T> {
	const deadline = Date.now() + timeout;
	let value = await read();

	while (!isDone(value)) {
		if (Date.now() > deadline) {
			assert.fail(
				`Timed out waiting for ${description}; last value: ${JSON.stringify(value)}`,
			);
		}

		await new Promise((resolve) => setTimeout(resolve, 100));
		value = await read();
	}

	return value;
}

function lensTitles(lenses: vscode.CodeLens[]): Map<number, string> {
	return new Map(lenses.map((lens) => [lens.range.start.line, lens.command?.title ?? ""]));
}

async function lensForLogs(): Promise<string | undefined> {
	const lenses = await vscode.commands.executeCommand<vscode.CodeLens[]>(
		"vscode.executeCodeLensProvider",
		gitignore,
	);
	return lensTitles(lenses).get(1);
}

describe("extension", () => {
	let document: vscode.TextDocument;

	before(async () => {
		document = await vscode.workspace.openTextDocument(gitignore);
		await vscode.window.showTextDocument(document);
	});

	it("activates for ignore files", async () => {
		assert.equal(document.languageId, "ignore");
		const extension = vscode.extensions.getExtension("Breadnaught.vscode-ignore")!;
		await waitFor("activation", () => extension.isActive, Boolean);
	});

	it("reports diagnostics", async () => {
		const diagnostics = await waitFor(
			"diagnostics",
			() => vscode.languages.getDiagnostics(gitignore),
			(value) => value.length >= 3,
		);

		const byLine = new Map(diagnostics.map((d) => [d.range.start.line, d.code]));

		assert.equal(byLine.get(2), "covered-pattern", "debug.log is covered by *.log");
		assert.equal(byLine.get(3), "duplicate-pattern", "second *.log is a duplicate");
		assert.equal(byLine.get(5), "ineffective-negation", "!build/keep.txt is blocked by build/");
		assert.equal(byLine.has(0), false);
		assert.equal(byLine.has(1), false);
		assert.equal(byLine.has(7), false, "foo#bar is a literal pattern, not a comment");
	});

	it("shows match counts as code lenses", async () => {
		const lenses = await vscode.commands.executeCommand<vscode.CodeLens[]>(
			"vscode.executeCodeLensProvider",
			gitignore,
			100,
		);
		const titles = lensTitles(lenses);

		assert.equal(titles.get(0), "1 folder");
		assert.equal(titles.get(1), "2 files");
		assert.equal(titles.get(4), "1 folder");
		assert.equal(titles.get(7), "1 file");
	});

	it("links patterns that name a single file", async () => {
		const links = await vscode.commands.executeCommand<vscode.DocumentLink[]>(
			"vscode.executeLinkProvider",
			gitignore,
		);
		const targets = links.map((link) =>
			path.relative(folder.fsPath, link.target!.fsPath).replaceAll("\\", "/"),
		);

		// `*.log` and `build/` match more than one thing, so only literal single-file patterns link
		assert.deepEqual(targets.toSorted(), ["debug.log", "foo#bar", "src/index.ts"]);
	});

	it("explains patterns on hover", async () => {
		const hovers = await vscode.commands.executeCommand<vscode.Hover[]>(
			"vscode.executeHoverProvider",
			gitignore,
			new vscode.Position(1, 2),
		);
		const text = hovers
			.flatMap((hover) => hover.contents)
			.map((content) => (typeof content === "string" ? content : content.value))
			.join("\n");

		assert.match(text, /Ignores files and folders matching `\*\.log` in any folder/);
		assert.match(text, /2 matches/);
	});

	it("offers quick fixes", async () => {
		const diagnostics = vscode.languages.getDiagnostics(gitignore);
		const duplicate = diagnostics.find((d) => d.code === "duplicate-pattern")!;

		const actions = await vscode.commands.executeCommand<vscode.CodeAction[]>(
			"vscode.executeCodeActionProvider",
			gitignore,
			duplicate.range,
		);

		assert.ok(actions.some((action) => action.title === "Remove duplicate pattern"));
		assert.ok(!actions.some((action) => /ineffective/.test(action.title)));
	});

	it("completes paths", async () => {
		const editor = vscode.window.activeTextEditor!;
		const end = document.lineAt(document.lineCount - 1).range.end;

		await editor.edit((edit) => edit.insert(end, "!src/"));
		const position = document.lineAt(document.lineCount - 1).range.end;

		try {
			const list = await vscode.commands.executeCommand<vscode.CompletionList>(
				"vscode.executeCompletionItemProvider",
				gitignore,
				position,
				"/",
			);
			const labels = list.items.map((item) =>
				typeof item.label === "string" ? item.label : item.label.label,
			);

			assert.ok(labels.includes("index.ts"), `got ${labels.join(", ")}`);
			assert.ok(labels.includes("util.ts"));

			const item = list.items.find((i) => i.label === "index.ts")!;
			const range = item.range as vscode.Range;
			assert.equal(range.start.character, "!src/".length, "range starts after the directory");
		} finally {
			await vscode.commands.executeCommand("undo");
		}
	});

	it("updates when files change on disk", async function () {
		// On a cold start VS Code's file watcher can take a few seconds to come up and miss
		// the first event, so recreate the file between attempts
		this.timeout(30_000);

		const files = [1, 2, 3].map((attempt) => path.join(folder.fsPath, `new-${attempt}.log`));
		let title: string | undefined;

		try {
			for (const file of files) {
				fs.writeFileSync(file, "");
				const expected = `${files.indexOf(file) + 3} files`;
				const deadline = Date.now() + 5_000;

				do {
					title = await lensForLogs();
					if (title === expected) {
						return;
					}
					await new Promise((resolve) => setTimeout(resolve, 100));
				} while (Date.now() < deadline);
			}

			assert.fail(`Code lens never refreshed after files were created; last title: ${title}`);
		} finally {
			for (const file of files) {
				fs.rmSync(file, { force: true });
			}
		}
	});

	it("puts toggled comments in the first column", async () => {
		const scratch = await vscode.workspace.openTextDocument({
			language: "ignore",
			content: "  indented\nplain\n",
		});
		const editor = await vscode.window.showTextDocument(scratch);

		try {
			editor.selection = new vscode.Selection(0, 0, 0, 0);
			await vscode.commands.executeCommand("editor.action.commentLine");
			assert.match(scratch.lineAt(0).text, /^#.*indented$/, "comment token is in column 0");

			await vscode.commands.executeCommand("editor.action.commentLine");
			assert.equal(scratch.lineAt(0).text, "  indented", "toggling again restores the line");
		} finally {
			await vscode.commands.executeCommand("workbench.action.revertAndCloseActiveEditor");
			await vscode.window.showTextDocument(document);
		}
	});

	it("answers ignore questions as a language model tool", async () => {
		assert.ok(vscode.lm.tools.some((tool) => tool.name === "checkIgnoreStatus"));

		const result = await vscode.lm.invokeTool("checkIgnoreStatus", {
			// `*.log` is on lines 2 and 4; like git, the last matching pattern is reported
			input: { paths: ["build/keep.txt", "src/index.ts", "nope/new.log", "src/util.ts"] },
			toolInvocationToken: undefined,
		});
		const text = result.content
			.map((part) => (part instanceof vscode.LanguageModelTextPart ? part.value : ""))
			.join("");

		assert.match(
			text,
			/build\/keep\.txt \(file\)\n- \.gitignore: Ignored because build\/ matches line 5: build\//,
		);
		assert.match(
			text,
			/src\/index\.ts \(file\)\n- \.gitignore: Ignored by line 7: src\/index\.ts/,
		);
		assert.match(
			text,
			/nope\/new\.log \(file, doesn't exist yet, checked as a file\)\n- \.gitignore: Ignored by line 4: \*\.log/,
		);
		assert.match(text, /src\/util\.ts \(file\)\n- \.gitignore: Not matched by any pattern/);
	});

	it("adds paths with the ignore path command", async () => {
		const target = vscode.Uri.joinPath(folder, "src", "util.ts");

		await vscode.commands.executeCommand("ignore.ignorePath", target);
		assert.match(document.getText(), /\n\/src\/util\.ts\n$/);
		assert.equal(document.isDirty, false, "the file is saved");

		// Running it again shouldn't add a duplicate, since the path is already ignored
		const before = document.getText();
		await vscode.commands.executeCommand("ignore.ignorePath", target);
		assert.equal(document.getText(), before);
	});

	it("adds folders with a trailing slash", async () => {
		await vscode.commands.executeCommand(
			"ignore.ignorePath",
			vscode.Uri.joinPath(folder, "src"),
		);
		assert.match(document.getText(), /\n\/src\/\n$/);
	});
});
