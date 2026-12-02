import { ProgressLocation, QuickPickItemKind, window } from "vscode";
import type { ExtensionContext, Memento, QuickPickItem } from "vscode";

const API = "https://api.github.com";
const RAW = "https://raw.githubusercontent.com/github/gitignore/main";

const LIST_TTL = 24 * 60 * 60 * 1000;
const SOURCE_TTL = 7 * 24 * 60 * 60 * 1000;

const REQUEST_TIMEOUT = 10_000;

interface Cached<T> {
	value: T;
	fetchedAt: number;
}

interface Template {
	name: string;

	/**
	 * Lives in the repository's `Global` folder (editors, operating systems,
	 * and tools), which GitHub's gitignore API doesn't list.
	 */
	global: boolean;
}

interface TemplateItem extends QuickPickItem {
	template?: Template;
}

let storage: Memento | undefined;

export function initTemplates(context: ExtensionContext): void {
	storage = context.globalState;
	// Superseded by `templates.languages`
	void storage.update("templates.list", undefined);
}

class TemplateError extends Error {}

function toItem(template: Template): TemplateItem {
	return { label: template.name, template };
}

async function fetchFromGitHub(url: string, accept: string): Promise<Response> {
	let response: Response;

	try {
		response = await fetch(url, {
			headers: {
				Accept: accept,
				"User-Agent": "vscode-ignore",
				"X-GitHub-Api-Version": "2022-11-28",
			},
			signal: AbortSignal.timeout(REQUEST_TIMEOUT),
		});
	} catch {
		throw new TemplateError(
			"Couldn't reach GitHub. Check your internet connection and try again.",
		);
	}

	if (response.status === 403 || response.status === 429) {
		throw new TemplateError(
			"GitHub's API rate limit was reached. Try again in a little while.",
		);
	}

	if (!response.ok) {
		throw new TemplateError(`GitHub responded with ${response.status} ${response.statusText}.`);
	}

	return response;
}

async function requestJson<T>(url: string): Promise<T> {
	return (await (await fetchFromGitHub(url, "application/vnd.github+json")).json()) as T;
}

async function requestText(url: string): Promise<string> {
	return (await fetchFromGitHub(url, "text/plain")).text();
}

/**
 * Returns a cached value when fresh, otherwise fetches it. Falls back to a stale value
 * when the request fails, so templates keep working offline once fetched.
 */
async function cached<T>(key: string, ttl: number, fetcher: () => Promise<T>): Promise<T> {
	const entry = storage?.get<Cached<T>>(key);

	if (entry && Date.now() - entry.fetchedAt < ttl) {
		return entry.value;
	}

	try {
		const value = await fetcher();

		await storage?.update(key, {
			value,
			fetchedAt: Date.now(),
		} satisfies Cached<T>);

		return value;
	} catch (error) {
		if (entry) {
			return entry.value;
		}

		throw error;
	}
}

async function getTemplates(): Promise<Template[]> {
	const [languages, globals] = await Promise.allSettled([
		cached("templates.languages", LIST_TTL, () =>
			requestJson<string[]>(`${API}/gitignore/templates`),
		),
		cached("templates.global", LIST_TTL, async () => {
			const entries = await requestJson<{ name: string; type: string }[]>(
				`${API}/repos/github/gitignore/contents/Global`,
			);

			return entries
				.filter((entry) => entry.type === "file" && entry.name.endsWith(".gitignore"))
				.map((entry) => entry.name.slice(0, -".gitignore".length));
		}),
	]);

	if (languages.status === "rejected") {
		throw languages.reason;
	}

	// Global templates are a bonus; don't fail the whole picker without them
	const globalNames = globals.status === "fulfilled" ? globals.value : [];

	return [
		...languages.value.map((name) => ({ name, global: false })),
		...globalNames.map((name) => ({ name, global: true })),
	];
}

function getTemplateSource({ name, global }: Template): Promise<string> {
	if (global) {
		return cached(`templates.global.${name}`, SOURCE_TTL, () =>
			requestText(`${RAW}/Global/${encodeURIComponent(name)}.gitignore`),
		);
	}

	return cached(`templates.source.${name}`, SOURCE_TTL, async () => {
		const { source } = await requestJson<{ source: string }>(
			`${API}/gitignore/templates/${encodeURIComponent(name)}`,
		);

		return source;
	});
}

export interface PickTemplatesOptions {
	title?: string;

	/**
	 * Let the user confirm without selecting anything, which returns an empty
	 * string.
	 */
	allowEmpty?: boolean;
}

/**
 * Prompts for one or more of GitHub's gitignore templates and returns their
 * combined contents, or `undefined` if cancelled or unavailable.
 */
export async function pickTemplates(
	options: PickTemplatesOptions = {},
): Promise<string | undefined> {
	const picker = window.createQuickPick<TemplateItem>();

	picker.title = options.title ?? "Add Templates";
	picker.placeholder = options.allowEmpty
		? "Select templates, or press Enter without selecting any to start empty"
		: "Select one or more templates";
	picker.canSelectMany = true;
	picker.matchOnDescription = true;
	picker.busy = true;

	picker.show();

	const loaded = getTemplates().then((templates) => {
		const languages = templates.filter((t) => !t.global).map(toItem);
		const globals = templates.filter((t) => t.global).map(toItem);

		picker.items = globals.length
			? [
					{
						label: "Languages and frameworks",
						kind: QuickPickItemKind.Separator,
					},
					...languages,
					{
						label: "Editors, operating systems, and tools",
						kind: QuickPickItemKind.Separator,
					},
					...globals,
				]
			: languages;
		picker.busy = false;
	});

	// The race below observes failures; this only stops them being reported as
	// unhandled when the picker was dismissed before loading finished
	loaded.catch(() => undefined);

	const selected = new Promise<readonly TemplateItem[] | undefined>((resolve) => {
		picker.onDidAccept(() => {
			if (picker.busy) {
				return;
			}

			resolve(picker.selectedItems);
			picker.hide();
		});

		picker.onDidHide(() => resolve(undefined));
	});

	try {
		await Promise.race([loaded, selected]);
		const items = await selected;

		if (!items) {
			return;
		}

		if (!items.length) {
			return options.allowEmpty ? "" : undefined;
		}

		const sources = await window.withProgress(
			{ location: ProgressLocation.Window, title: "Fetching templates" },
			() => Promise.all(items.map((item) => getTemplateSource(item.template!))),
		);

		if (sources.length === 1) {
			return sources[0];
		}

		return sources
			.map((source, i) => `### ${items[i].label} ###\n\n${source.trim()}\n`)
			.join("\n");
	} catch (error) {
		const message = error instanceof TemplateError ? error.message : String(error);
		void window.showErrorMessage(`Couldn't load templates: ${message}`);

		return undefined;
	} finally {
		picker.dispose();
	}
}
