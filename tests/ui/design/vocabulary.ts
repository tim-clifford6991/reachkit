// The files a design rule reads: every file under a directory, never a list of them.
import { readFileSync, readdirSync, statSync, existsSync } from "node:fs";
import path from "node:path";

export const REPO_ROOT = path.resolve(import.meta.dirname, "../../..");
export const SRC_DIR = path.join(REPO_ROOT, "src");

/** Every file under `dir` whose repo-relative path the predicate keeps,
 *  sorted, as repo-relative POSIX paths. */
export function walkFiles(dir: string, keep: (rel: string) => boolean): string[] {
  const out: string[] = [];
  const visit = (abs: string): void => {
    if (!existsSync(abs)) return;
    for (const entry of readdirSync(abs).sort()) {
      const child = path.join(abs, entry);
      if (statSync(child).isDirectory()) visit(child);
      else {
        const rel = path.relative(REPO_ROOT, child).split(path.sep).join("/");
        if (keep(rel)) out.push(rel);
      }
    }
  };
  visit(dir);
  return out;
}

export const read = (rel: string): string => readFileSync(path.join(REPO_ROOT, rel), "utf8");
