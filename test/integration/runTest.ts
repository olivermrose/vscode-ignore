import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import process from "node:process";

import { runTests } from "@vscode/test-electron";

const GITIGNORE = `node_modules/
*.log
debug.log
*.log
build/
!build/keep.txt
src/index.ts
foo#bar
`;

const FILES = [
	"node_modules/pkg/index.js",
	"app.log",
	"debug.log",
	"build/out.js",
	"build/keep.txt",
	"src/index.ts",
	"src/util.ts",
	"foo#bar",
];

async function main(): Promise<void> {
	const root = path.resolve(__dirname, "../..");
	const workspace = fs.mkdtempSync(path.join(os.tmpdir(), "vscode-ignore-it-"));

	try {
		fs.writeFileSync(path.join(workspace, ".gitignore"), GITIGNORE);

		for (const file of FILES) {
			fs.mkdirSync(path.join(workspace, path.dirname(file)), { recursive: true });
			fs.writeFileSync(path.join(workspace, file), "");
		}

		await runTests({
			// The minimum version in `engines.vscode`
			version: process.env.VSCODE_VERSION ?? "1.110.0",
			extensionDevelopmentPath: root,
			extensionTestsPath: path.join(__dirname, "index.js"),
			launchArgs: [workspace, "--disable-extensions", "--disable-workspace-trust"],
		});
	} finally {
		fs.rmSync(workspace, { recursive: true, force: true });
	}
}

main().catch((error) => {
	console.error(error);
	process.exit(1);
});
