// A module the database suites import must run the database job, or a pull request that breaks one merges with them skipped.
import { existsSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import ts from "typescript";
import { expect, it } from "vitest";
import { classify } from "../../scripts/ci-changes.mjs";
import { LIVE_SCHEMA_TESTS } from "../../scripts/live-schema-tests.mjs";

const ROOT = path.resolve(__dirname, "../..");

it("every module a live-schema suite imports at run time runs the database job", () => {
  const reached = liveSchemaImports();
  expect(reached.length).toBeGreaterThan(LIVE_SCHEMA_TESTS.length);
  const skipped = reached.filter((f) => !classify([f]).db);
  expect(skipped).toEqual([]);
});

// Static imports are followed to the end; a dynamic `import()` counts only the
// module it names, because following those reaches most of src/lib.
function liveSchemaImports(): string[] {
  const seen = new Set<string>();
  const queue = LIVE_SCHEMA_TESTS.map((f) => path.join(ROOT, f));
  while (queue.length > 0) {
    const file = queue.pop()!;
    if (seen.has(file)) continue;
    seen.add(file);
    for (const { spec, dynamic } of runtimeImports(file)) {
      const target = resolveImport(file, spec);
      if (!target) continue;
      if (dynamic) seen.add(target);
      else queue.push(target);
    }
  }
  return [...seen].map((f) => path.relative(ROOT, f)).sort();
}

function runtimeImports(file: string): { spec: string; dynamic: boolean }[] {
  const source = ts.createSourceFile(file, readFileSync(file, "utf8"), ts.ScriptTarget.Latest, true);
  const out: { spec: string; dynamic: boolean }[] = [];
  const visit = (node: ts.Node) => {
    if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
      const clause = node.importClause;
      const named = clause?.namedBindings;
      const typeOnly =
        clause?.isTypeOnly ||
        (!!clause && !clause.name && !!named && ts.isNamedImports(named) && named.elements.length > 0 && named.elements.every((e) => e.isTypeOnly));
      if (!typeOnly) out.push({ spec: node.moduleSpecifier.text, dynamic: false });
    } else if (ts.isExportDeclaration(node) && node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier) && !node.isTypeOnly) {
      out.push({ spec: node.moduleSpecifier.text, dynamic: false });
    } else if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) {
      const [arg] = node.arguments;
      if (arg && ts.isStringLiteralLike(arg)) out.push({ spec: arg.text, dynamic: true });
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return out;
}

function resolveImport(from: string, spec: string): string | null {
  let base: string;
  if (spec.startsWith("@/")) base = path.join(ROOT, "src", spec.slice(2));
  else if (spec.startsWith(".")) base = path.resolve(path.dirname(from), spec);
  else return null;
  const candidates = [base, ...[".ts", ".tsx", ".mjs", ".js"].map((x) => base + x), path.join(base, "index.ts"), path.join(base, "index.tsx")];
  const found = candidates.find((c) => existsSync(c) && statSync(c).isFile());
  if (!found) throw new Error(`${path.relative(ROOT, from)} imports ${spec}, which resolves to no file`);
  return found;
}
