import {
  isJsxAttribute,
  isJsxElement,
  isJsxExpression,
  isJsxFragment,
  isJsxText,
  isStringLiteral,
  type Node,
} from 'typescript/ast';
import { API, ScriptKind } from 'typescript/sync';
import { describe, expect, it } from 'vitest';

import { readFileSync, readdirSync } from 'node:fs';
import { join, relative } from 'node:path';

/**
 * Finds user-visible string literals in source: JSX text with letters,
 * string literals in known user-visible attributes, and bare literals in
 * JSX expression containers. Hardcoded copy renders English on every
 * locale and is invisible on /en-XA/ (unbracketed).
 */

const ROOT = join(import.meta.dirname, '..');
const SRC_ROOT = join(ROOT, 'src');

const USER_VISIBLE_ATTRS = new Set([
  'placeholder',
  'aria-label',
  'title',
  'alt',
  'label',
]);

/** Generated output and non-UI sources the scan skips. */
const SKIP_DIRS = new Set([
  'paraglide',
  // Application-owned page prose (legal/about, …). Operators edit these
  // files in place; they are not UI chrome and must not route through
  // Paraglide. See src/content/legal/.
  'content',
]);
const SKIP_FILES = /\.test\.tsx?$|routeTree\.gen\.ts$/;

function sourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (SKIP_DIRS.has(entry.name)) continue;
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...sourceFiles(path));
    } else if (/\.tsx?$/.test(entry.name) && !SKIP_FILES.test(entry.name)) {
      out.push(path);
    }
  }
  return out;
}

function scanFile(api: API, path: string): string[] {
  const violations: string[] = [];
  const retained = api.createSourceFile(path, readFileSync(path, 'utf8'), {
    scriptKind: path.endsWith('.tsx') ? ScriptKind.TSX : ScriptKind.TS,
  });
  try {
    const source = retained.sourceFile;

    const report = (node: Node, text: string) => {
      const trimmed = text.trim();
      if (!/[A-Za-z]{2,}/.test(trimmed)) return; // symbols/single letters: not copy
      const { line } = source.getLineAndCharacterOfPosition(
        node.getStart(source),
      );
      violations.push(`:${line + 1} — ${JSON.stringify(trimmed)}`);
    };

    const visit = (node: Node) => {
      if (isJsxText(node)) {
        report(node, node.text);
      } else if (
        isJsxAttribute(node) &&
        USER_VISIBLE_ATTRS.has(node.name.getText(source)) &&
        node.initializer
      ) {
        if (isStringLiteral(node.initializer)) {
          report(node, node.initializer.text);
        } else if (
          isJsxExpression(node.initializer) &&
          node.initializer.expression &&
          isStringLiteral(node.initializer.expression)
        ) {
          report(node, node.initializer.expression.text);
        }
      } else if (
        isJsxExpression(node) &&
        node.expression &&
        isStringLiteral(node.expression) &&
        (isJsxElement(node.parent) || isJsxFragment(node.parent))
      ) {
        report(node, node.expression.text);
      }
      node.forEachChild(visit);
    };
    visit(source);
    return violations;
  } finally {
    retained.dispose();
  }
}

function scan(): Map<string, string[]> {
  const byFile = new Map<string, string[]>();
  const api = new API({ cwd: ROOT });
  try {
    for (const path of sourceFiles(SRC_ROOT)) {
      const violations = scanFile(api, path);
      if (violations.length > 0) {
        byFile.set(relative(ROOT, path), violations);
      }
    }
  } finally {
    api.close();
  }
  return byFile;
}

describe('hardcoded-copy guard (en-XA coverage companion)', () => {
  const results = scan();

  it('routes user-visible strings through the localization seams', () => {
    const violations = [...results.entries()].flatMap(([file, hits]) =>
      hits.map((hit) => `${file}${hit}`),
    );
    expect(
      violations,
      `Hardcoded user-visible copy — route it through Paraglide messages ` +
        `(the authored messages/ catalogs) or the existing copy ` +
        `seam:\n${violations.join('\n')}`,
    ).toEqual([]);
  });
});
