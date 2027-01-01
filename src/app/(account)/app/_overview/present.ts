/** A sentence that explains a number, closed until the founder opens it (SPEC §4). daisyUI
 * `collapse` on a `details`: the `summary` is the card's own name or the tile's own number, so
 * there is no second control and no word for one, and it opens without a client bundle. `head` is
 * a card's title row. */
export const CLOSED = Object.freeze({
  root: "collapse collapse-arrow min-w-0 rounded-none",
  head: "collapse-title min-h-0 p-0 pe-10",
  body: "collapse-content flex min-w-0 flex-col gap-1 px-0 pt-2",
});
