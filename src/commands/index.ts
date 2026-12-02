import { commands } from "vscode";
import type { Disposable } from "vscode";

import { checkPath } from "./checkPath";
import { chooseTemplate } from "./chooseTemplate";
import { ignorePath } from "./ignorePath";
import { newFile } from "./newFile";

export function registerCommands(): Disposable[] {
	return [
		commands.registerCommand("ignore.checkPath", checkPath),
		commands.registerCommand("ignore.chooseTemplate", chooseTemplate),
		commands.registerCommand("ignore.ignorePath", ignorePath),
		commands.registerCommand("ignore.newFile", newFile),
	];
}
