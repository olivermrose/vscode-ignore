import { defineConfig } from "rolldown";

export default defineConfig({
	input: "src/extension.ts",
	platform: "node",
	external: ["vscode"],
	// VS Code 1.110 ships with Node 22
	transform: { target: "node22" },
	output: {
		file: "dist/extension.js",
		format: "cjs",
		minify: true,
		sourcemap: true,
		cleanDir: true,
	},
});
