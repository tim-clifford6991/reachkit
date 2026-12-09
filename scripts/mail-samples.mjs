#!/usr/bin/env node
// `npm run mail:samples` — every mail kind, every state in `emails/variants/` and the parts preview, written as the HTML and the
// plain-text twin a send carries, for the render check (docs/DESIGN.md *The render check*).
//
// Both bodies and the subject come from `composeAnyKind` and each variant's own `compose`, the composer a send uses: never
// `email export --plainText`, whose text is not the twin we send. jiti runs the TypeScript fixtures as they are, `@/` alias
// included. Nothing here reaches a vendor, a database or a clock.
import { mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createJiti } from "jiti";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const OUT_DIR = path.join(ROOT, ".review", "mails");
const VARIANTS = path.join(ROOT, "emails", "variants");

/** Gmail clips a message past this, hiding the footer's opt-out. */
const GMAIL_CLIP_BYTES = 102 * 1024;

const jiti = createJiti(import.meta.url, { alias: { "@": path.join(ROOT, "src") }, jsx: { runtime: "automatic" }, fsCache: false });

/** Writes one mail's two bodies and returns its manifest row. */
function write(name, dir, mail) {
  const html = path.join(dir, `${name}.html`);
  writeFileSync(html, mail.html, "utf8");
  writeFileSync(path.join(dir, `${name}.txt`), mail.text, "utf8");
  const bytes = Buffer.byteLength(mail.html, "utf8");
  return { name, subject: mail.subject, html: path.relative(OUT_DIR, html), text: path.relative(OUT_DIR, html).replace(/\.html$/, ".txt"), bytes };
}

async function main() {
  await jiti.import(path.join(ROOT, "emails", "_env.ts"));
  const { MAIL_KINDS } = await jiti.import(path.join(ROOT, "src", "lib", "mail", "kinds.ts"));
  const { composeAnyKind } = await jiti.import(path.join(ROOT, "tests", "mail", "preview", "kinds.ts"));

  rmSync(OUT_DIR, { recursive: true, force: true });
  mkdirSync(path.join(OUT_DIR, "variants"), { recursive: true });

  const rows = [];
  for (const kind of Object.keys(MAIL_KINDS).sort()) rows.push(write(kind, OUT_DIR, await composeAnyKind(kind)));
  // A state of a kind above, or the parts preview: each file says how it composes, so no second list of them is kept here.
  for (const file of readdirSync(VARIANTS).filter((f) => f.endsWith(".tsx")).sort()) {
    const { compose } = await jiti.import(path.join(VARIANTS, file));
    if (typeof compose !== "function") throw new Error(`mail:samples — emails/variants/${file} exports no compose().`);
    rows.push(write(path.basename(file, ".tsx"), path.join(OUT_DIR, "variants"), await compose()));
  }

  writeFileSync(path.join(OUT_DIR, "index.json"), `${JSON.stringify(rows, null, 2)}\n`, "utf8");
  console.log(`${rows.length} mails rendered to ${path.relative(ROOT, OUT_DIR)}/\n`);
  for (const row of rows) {
    const clipped = row.bytes >= GMAIL_CLIP_BYTES ? "  CLIPPED IN GMAIL" : "";
    console.log(`  ${row.html.padEnd(40)}${`${(row.bytes / 1024).toFixed(1)} KB`.padEnd(10)}${row.subject}${clipped}`);
  }
  if (rows.some((row) => row.bytes >= GMAIL_CLIP_BYTES)) process.exit(1);
}

await main();
