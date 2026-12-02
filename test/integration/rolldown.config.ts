import { defineConfig } from "rolldown";

export default defineConfig({
	input: {
		runTest: "test/integration/runTest.ts",
		index: "test/integration/index.ts",
		"extension.test": "test/integration/extension.test.ts",
	},
	platform: "node",
	external: ["vscode"],
	output: {
		dir: "out/integration",
		format: "cjs",
		entryFileNames: "[name].js",
		cleanDir: true,
	},
});
