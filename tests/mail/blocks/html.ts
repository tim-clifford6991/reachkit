// A block list drawn on its own, through the same React Email nodes and omission `composeMail()` uses.
import { createElement, Fragment } from "react";
import { render } from "react-email";
import { blockNodes } from "../../../src/lib/mail/blocks/nodes";
import type { MailBlock } from "../../../src/lib/mail/blocks/types";

export async function renderBlocksHtml(blocks: readonly MailBlock[]): Promise<{ html: string; omitted: readonly number[] }> {
  const { nodes, omitted } = blockNodes(blocks);
  const html = await render(createElement(Fragment, null, nodes));
  return { html: html.replace(/^<!DOCTYPE[^>]*>/i, "").replace(/<!--(?:\$[?!/]?|\/\$|html|head|body)-->/g, ""), omitted };
}
