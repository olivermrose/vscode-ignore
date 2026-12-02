import fs from "node:fs/promises";

import { EventEmitter, workspace } from "vscode";
import type { Disposable, Event } from "vscode";

import type { TreeEntry } from "./analyze";

/**
 * Caches directory listings for the workspace until files are created or
 * deleted, so re-analyzing on keystrokes doesn't hit the disk.
 */
export class FileTree implements Disposable {
	readonly #cache = new Map<string, Promise<TreeEntry[] | undefined>>();
	readonly #emitter = new EventEmitter<void>();
	readonly #watcher = workspace.createFileSystemWatcher("**/*", false, true, false);

	#changeTimer: ReturnType<typeof setTimeout> | undefined;

	public readonly onDidChange: Event<void> = this.#emitter.event;

	public constructor() {
		this.#watcher.onDidCreate(() => this.#invalidate());
		this.#watcher.onDidDelete(() => this.#invalidate());
	}

	public read(dir: string): Promise<TreeEntry[] | undefined> {
		let entries = this.#cache.get(dir);

		if (!entries) {
			entries = fs.readdir(dir, { withFileTypes: true }).then(
				// Symlinks are reported as non-directories, matching git's
				// behavior
				(dirents) => dirents.map((d) => ({ name: d.name, isDirectory: d.isDirectory() })),
				() => {
					// Don't remember failures; the directory may be readable
					// next time
					this.#cache.delete(dir);
					return undefined;
				},
			);

			this.#cache.set(dir, entries);
		}

		return entries;
	}

	public dispose(): void {
		clearTimeout(this.#changeTimer);

		this.#watcher.dispose();
		this.#emitter.dispose();
		this.#cache.clear();
	}

	#invalidate(): void {
		// Watcher events report real paths, which won't match cached keys when
		// the workspace is opened through a symlink (or with different casing),
		// so clear everything. It's cheap to rebuild since excluded directories
		// are never read.
		this.#cache.clear();

		clearTimeout(this.#changeTimer);
		this.#changeTimer = setTimeout(() => this.#emitter.fire(), 300);
	}
}
