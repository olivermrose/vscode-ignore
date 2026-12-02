import path from "node:path";

import Mocha from "mocha";

export function run(): Promise<void> {
	const mocha = new Mocha({ ui: "bdd", timeout: 20_000, color: true });
	mocha.addFile(path.join(__dirname, "extension.test.js"));

	return new Promise((resolve, reject) => {
		mocha.run((failures) => {
			if (failures) {
				reject(new Error(`${failures} integration tests failed`));
			} else {
				resolve();
			}
		});
	});
}
