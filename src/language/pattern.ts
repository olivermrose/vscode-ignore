import path from "node:path/posix";

import type { Dialect } from "./flavors";

export interface Pattern {
	/**
	 * Zero-based line number.
	 */
	line: number;

	/**
	 * Column of the first character, including any leading `!`.
	 */
	start: number;

	/**
	 * Column after the last significant character (trailing whitespace
	 * excluded).
	 */
	end: number;

	/**
	 * The pattern as written, minus insignificant whitespace.
	 */
	text: string;

	/**
	 * The pattern after removing `!` and anchoring/directory slashes.
	 */
	body: string;
	negated: boolean;
	directoryOnly: boolean;

	/**
	 * Matched against the full relative path rather than just the basename.
	 */
	anchored: boolean;

	/**
	 * Contains unescaped wildcards or character classes.
	 */
	isDynamic: boolean;

	/**
	 * For anchored patterns, the literal directories leading up to the first
	 * wildcard, e.g. `["a", "a/b"]` for `a/b/*.js`.
	 */
	literalParents: string[];

	/**
	 * Set when the pattern has no wildcards and can be compared as a plain
	 * string.
	 */
	literal?: string;
	regex?: RegExp;
	ignoreCase: boolean;
}

export interface ParseOptions {
	dialect: Dialect;
	ignoreCase?: boolean;
}

export function parsePatterns(text: string, options: ParseOptions): Pattern[] {
	const patterns: Pattern[] = [];
	const lines = text.split(/\r?\n/);

	for (let i = 0; i < lines.length; i++) {
		const pattern = parseLine(lines[i], i, options);

		if (pattern) {
			patterns.push(pattern);
		}
	}

	return patterns;
}

export function parseLine(
	lineText: string,
	line: number,
	options: ParseOptions,
): Pattern | undefined {
	const { dialect, ignoreCase = false } = options;

	// Only a `#` in the first column starts a comment. An indented `#` is a
	// pattern, which is a common mistake that the diagnostics then surface.
	if (lineText.startsWith("#") || !/\S/.test(lineText)) {
		return;
	}

	let start: number;
	let end: number;

	if (dialect === "docker") {
		start = lineText.search(/\S/);
		end = lineText.trimEnd().length;
	} else {
		// Git keeps leading whitespace and only trims unescaped trailing
		// spaces (not tabs)
		start = 0;
		end = lineText.length;

		while (end > 0 && lineText[end - 1] === " " && !isEscaped(lineText, end - 1)) {
			end--;
		}
	}

	const text = lineText.slice(start, end);

	const negated = text.startsWith("!");
	let body = negated ? text.slice(1) : text;

	let anchored: boolean;
	let directoryOnly = false;

	if (dialect === "docker") {
		// Docker runs patterns through Go's `filepath.Clean` and treats them
		// all as relative to the build context.
		body = path.normalize(body.trim()).replace(/^\/+/, "").replace(/\/+$/, "");
		if (body === ".") {
			body = "";
		}

		anchored = true;
	} else {
		if (body.endsWith("/") && !isEscaped(body, body.length - 1)) {
			directoryOnly = true;
			body = body.slice(0, -1);
		}

		anchored = body.includes("/");

		if (body.startsWith("/")) {
			body = body.slice(1);
		}
	}

	const isDynamic = hasWildcard(body);

	const pattern: Pattern = {
		line,
		start,
		end,
		text,
		body,
		negated,
		directoryOnly,
		anchored,
		isDynamic,
		literalParents: anchored ? getLiteralParents(body) : [],
		ignoreCase,
	};

	// A trailing unescaped backslash makes the pattern invalid, so it matches
	// nothing
	if (!body || isEscaped(`${body} `, body.length)) {
		return pattern;
	}

	if (isDynamic) {
		try {
			pattern.regex = new RegExp(`^${compile(body, anchored)}$`, ignoreCase ? "i" : "");
		} catch {
			// Unclosed bracket or unknown character class; git matches nothing for these
		}
	} else {
		const literal = unescape(body);
		pattern.literal = ignoreCase ? literal.toLowerCase() : literal;
	}

	return pattern;
}

/**
 * Whether `pattern` matches the entry directly, without considering its parent
 * directories.
 *
 * `relPath` is relative to the ignore file's root and uses `/` separators.
 */
export function matchesEntry(pattern: Pattern, relPath: string, isDirectory: boolean): boolean {
	if (pattern.directoryOnly && !isDirectory) {
		return false;
	}

	const subject = pattern.anchored ? relPath : relPath.slice(relPath.lastIndexOf("/") + 1);

	if (pattern.literal !== undefined) {
		return (pattern.ignoreCase ? subject.toLowerCase() : subject) === pattern.literal;
	}

	return pattern.regex?.test(subject) ?? false;
}

/**
 * Escapes a literal path segment so it can be written to an ignore file. `#`, `!`, and
 * spaces only need escaping when the segment starts the line.
 */
export function escapePattern(segment: string, atLineStart = true): string {
	const escaped = segment.replace(/[\\*?[]/g, "\\$&");

	return (atLineStart ? escaped.replace(/^[#! ]/, "\\$&") : escaped).replace(
		/ $/,
		(space, offset: number, text: string) => (isEscaped(text, offset) ? space : "\\ "),
	);
}

function isEscaped(text: string, index: number): boolean {
	let backslashes = 0;

	for (let i = index - 1; i >= 0 && text[i] === "\\"; i--) {
		backslashes++;
	}

	return backslashes % 2 === 1;
}

function hasWildcard(body: string): boolean {
	for (let i = 0; i < body.length; i++) {
		const char = body[i];

		if (char === "\\") {
			i++;
		} else if (char === "*" || char === "?" || char === "[") {
			return true;
		}
	}

	return false;
}

function unescape(text: string): string {
	return text.replace(/\\(.)/g, "$1");
}

/**
 * Splits on `/`, except inside character classes, where git treats it as a
 * literal that can never match.
 */
function splitSegments(body: string): string[] {
	const segments: string[] = [];
	let current = "";

	for (let i = 0; i < body.length; i++) {
		const char = body[i];

		if (char === "\\") {
			current += body.slice(i, i + 2);
			i++;
		} else if (char === "[") {
			const end = findBracketEnd(body, i);
			current += body.slice(i, end + 1);
			i = end;
		} else if (char === "/") {
			segments.push(current);
			current = "";
		} else {
			current += char;
		}
	}

	segments.push(current);
	return segments;
}

/**
 * Index of the `]` closing the class opened at `open`, or `open` if it's unclosed.
 */
function findBracketEnd(body: string, open: number): number {
	let i = open + 1;

	if (body[i] === "!" || body[i] === "^") {
		i++;
	}
	// A `]` immediately after the opening bracket is literal
	if (body[i] === "]") {
		i++;
	}

	for (; i < body.length; i++) {
		if (body[i] === "\\") {
			i++;
		} else if (body[i] === "[" && body[i + 1] === ":") {
			const close = body.indexOf(":]", i + 2);

			if (close !== -1) {
				i = close + 1;
			}
		} else if (body[i] === "]") {
			return i;
		}
	}

	return open;
}

function getLiteralParents(body: string): string[] {
	const segments = splitSegments(body);
	const parents: string[] = [];

	for (let i = 0; i < segments.length - 1; i++) {
		if (hasWildcard(segments[i])) {
			break;
		}

		parents.push(
			segments
				.slice(0, i + 1)
				.map(unescape)
				.join("/"),
		);
	}

	return parents;
}

function compile(body: string, anchored: boolean): string {
	if (!anchored) {
		return compileSegment(body);
	}

	const segments = splitSegments(body);
	let source = "";
	// Whether the next literal segment must be preceded by a `/`
	let needsSeparator = false;

	for (let i = 0; i < segments.length; i++) {
		const segment = segments[i];
		const isLast = i === segments.length - 1;

		if (segment !== "**") {
			source += (needsSeparator ? "/" : "") + compileSegment(segment);
			needsSeparator = true;
		} else if (!needsSeparator) {
			// Leading `**/` matches in all directories; a lone `**` matches
			// everything
			source += isLast ? ".*" : "(?:.*/)?";
		} else if (isLast) {
			// Trailing `/**` matches everything inside, but not the directory
			// itself
			source += "/.+";
		} else {
			// `/**/` matches zero or more directories
			source += "(?:/.+)?";
		}
	}

	return source;
}

function compileSegment(segment: string): string {
	let source = "";

	for (let i = 0; i < segment.length; i++) {
		const char = segment[i];

		if (char === "\\") {
			i++;
			source += escapeRegex(segment[i] ?? "\\");
		} else if (char === "*") {
			while (segment[i + 1] === "*") {
				i++;
			}
			source += "[^/]*";
		} else if (char === "?") {
			source += "[^/]";
		} else if (char === "[") {
			const bracket = compileBracket(segment, i);

			source += bracket.source;
			i = bracket.end;
		} else {
			source += escapeRegex(char);
		}
	}

	return source;
}

const POSIX_CLASSES: Record<string, string> = {
	alnum: "a-zA-Z0-9",
	alpha: "a-zA-Z",
	blank: " \\t",
	cntrl: "\\x00-\\x1f\\x7f",
	digit: "0-9",
	graph: "\\x21-\\x7e",
	lower: "a-z",
	print: "\\x20-\\x7e",
	punct: "!-\\/:-@\\[-`{-~",
	space: " \\t\\n\\r\\f\\v",
	upper: "A-Z",
	xdigit: "0-9A-Fa-f",
};

/**
 * Compiles the character class opened at `open`. Throws for an unclosed class, which git
 * treats as matching nothing.
 */
function compileBracket(segment: string, open: number): { source: string; end: number } {
	let i = open + 1;
	let negated = false;
	let content = "";

	if (segment[i] === "!" || segment[i] === "^") {
		negated = true;
		i++;
	}

	// A `]` immediately after the opening bracket is literal
	let first = true;

	for (; i < segment.length; i++) {
		let char = segment[i];

		if (char === "]" && !first) {
			return {
				source: negated ? `[^/${content}]` : `[${content}]`,
				end: i,
			};
		}

		first = false;

		if (char === "[" && segment[i + 1] === ":") {
			const close = segment.indexOf(":]", i + 2);
			const name = close === -1 ? undefined : segment.slice(i + 2, close);

			if (name !== undefined && Object.hasOwn(POSIX_CLASSES, name)) {
				content += POSIX_CLASSES[name];
				i = close + 1;

				continue;
			}

			if (name !== undefined) {
				throw new SyntaxError(`Unknown character class: ${name}`);
			}
		}

		if (char === "\\") {
			i++;
			char = segment[i];

			if (char === undefined) {
				break;
			}
		}

		if (segment[i + 1] === "-" && segment[i + 2] !== undefined && segment[i + 2] !== "]") {
			i += 2;
			let rangeEnd = segment[i];

			if (rangeEnd === "\\") {
				i++;
				rangeEnd = segment[i];

				if (rangeEnd === undefined) {
					break;
				}
			}

			// Git ignores a reversed range rather than rejecting the whole class
			if (char <= rangeEnd) {
				content += `${escapeClassChar(char)}-${escapeClassChar(rangeEnd)}`;
			}
		} else {
			content += escapeClassChar(char);
		}
	}

	throw new SyntaxError("Unclosed character class");
}

function escapeRegex(text: string): string {
	return text.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");
}

function escapeClassChar(char: string): string {
	return /[\\\]^[-]/.test(char) ? `\\${char}` : char;
}

/**
 * Builds a pattern that matches exactly one path. `relPath` is relative to the ignore
 * file's root and uses `/` separators.
 */
export function pathToPattern(relPath: string, isFolder: boolean, dialect: Dialect): string {
	const isDocker = dialect === "docker";
	const escaped = relPath
		.split("/")
		.map((segment, i) => escapePattern(segment, isDocker && i === 0))
		.join("/");

	// Docker patterns are always relative to the root, so the leading slash is redundant
	if (isDocker) {
		return escaped;
	}

	// The leading slash anchors the pattern so it doesn't also match deeper paths
	return `/${escaped}${isFolder ? "/" : ""}`;
}
