import path from "node:path";

/**
 * How patterns in an ignore file are matched against paths.
 *
 * - `git`: gitignore semantics. Most tools (npm, Prettier, ESLint, etc.) follow
 *   these.
 * - `docker`: every pattern is relative to the build context and paths inside an
 *   excluded directory can still be re-included.
 * - `none`: the syntax isn't glob-based (e.g. Mercurial defaults to regex), so
 *   only text-based checks are performed.
 */
export type Dialect = "git" | "docker" | "none";

export interface Flavor {
	name: string;
	filename: string;
	dialect: Dialect;
}

const FLAVOR_TABLE: [name: string, prefix?: string, dialect?: Dialect][] = [
	["alex"],
	["AWS Elastic Beanstalk", "eb"],
	["Bazaar", "bzr"],
	["Bazel"],
	["Chef"],
	["Cloud Foundry", "cf"],
	["Concurrent Versions System", "cvs"],
	["Cursor"],
	["Darcs", "boring"],
	["DeployHQ", "deploy"],
	["Docker", undefined, "docker"],
	["Eleventy"],
	["ESLint"],
	["fd"],
	["Floobits", "floo"],
	["Gemini CLI", "gemini"],
	["Generic (ripgrep, fd, ag)", ""],
	["Git"],
	["Google Cloud", "gcloud"],
	["Helm"],
	["Heroku Slug Compiler", "slug"],
	["JSHint"],
	["markdownlint"],
	["Mercurial", "hg", "none"],
	["Monotone", "mtn-"],
	["Mozilla Jetpack", "jpm"],
	["nodemon"],
	["npm"],
	["Nuxt"],
	["Perforce", "p4"],
	["Podman", "container", "docker"],
	["Prettier"],
	["ripgrep", "rg"],
	["Solhint"],
	["Stylelint"],
	["Stylint"],
	["Swagger Codegen", "swagger-codegen-"],
	["Syncthing", "st"],
	["Team Foundation", "tf"],
	["Terraform"],
	["Tokei", "toke"],
	["Up"],
	["Vercel"],
	["VS Code Extension", "vscode"],
	["WordPress CLI", "dist"],
	["Yarn"],
];

export const flavors: Flavor[] = FLAVOR_TABLE.map(([name, prefix, dialect = "git"]) => ({
	name,
	filename: `.${(prefix ?? name).toLowerCase()}ignore`,
	dialect,
}));

const flavorsByFilename = new Map(flavors.map((flavor) => [flavor.filename, flavor]));

export function getFlavor(fileName: string): Flavor | undefined {
	return flavorsByFilename.get(path.basename(fileName));
}

export function getDialect(fileName: string): Dialect {
	const basename = path.basename(fileName);
	const flavor = flavorsByFilename.get(basename);

	if (flavor) {
		return flavor.dialect;
	}

	// Per-Dockerfile ignore files, e.g. `api.Dockerfile.dockerignore`
	if (basename.endsWith(".dockerignore")) {
		return "docker";
	}

	return "git";
}

/**
 * The directory that patterns in the given ignore file are relative to, or
 * `undefined` if the file applies globally (e.g. git's `core.excludesFile`)
 * and has no single root.
 */
export function getPatternRoot(fsPath: string): string | undefined {
	const normalized = fsPath.split(path.sep).join("/");

	if (normalized.endsWith("/.git/info/exclude")) {
		return path.resolve(path.dirname(fsPath), "..", "..");
	}

	if (normalized.endsWith("/.config/git/ignore")) {
		return undefined;
	}

	return path.dirname(fsPath);
}
