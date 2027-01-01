// BUILD §6.6 — what one tracked rival's size *is*, with nothing that
// measures it.
//
// **Its own file so a screen can name the type without buying the vendor**. `size.ts` declares the
// measurement — it imports `rankedKeywords`, and through it the whole DataForSEO client. Overview
// reads the stored entry, so the type reached it through `size.ts`, and with it the vendor:
// `tests/app/overview/page.test.tsx` asserts that this screen's module graph reaches no vendor
// client at all, and it stopped being true.
//
// The break is at file granularity and takes no dependency out: the shape moves to a leaf that
// imports one type and nothing else, `size.ts` re-exports it so every existing spelling is
// unchanged, and the measurement stays exactly where it was.
import type { RivalSizeBand } from "./band";

/**
 * One tracked rival's size, or that it has none.
 *
 * The `unsized` arm carries **no** band and **no** count, so no surface can print a band for a
 * rival that has not been measured — the arm is a state, never a `null`, an
 * `undefined` or an omitted element.
 *
 * `current` is required on the `sized` arm: a surface cannot omit the
 * distinction between a count taken in this pass and one carried forward
 * from an earlier one by omitting a field.
 */
export type RivalSize =
  | {
      domain: string;
      state: "sized";
      /** Searches this rival appears in: the vendor's own total, or — where it reported none — the
       * rows that call bought, which understates and so bands nearer. A plain number either way:
       * the stored blob's shape is unchanged, so no report version moves. */
      rankedCount: number;
      /** Which of the two `rankedCount` is. `total` is the vendor's own count and a measurement at
       * any size; `rows` is the rows that call bought, so at the row cap it is only a floor.
       * Absent on an older entry: a count above the cap can only have been a total, so there only
       * a count exactly at the cap is unknown. */
      countIs?: "total" | "rows";
      /** Derived from `rankedCount` and the customer's own count, never
       *  stored independently of them: re-deriving from the two counts
       *  reproduces this value, and a test asserts it. */
      band: RivalSizeBand;
      at: Date;
      current: boolean;
    }
  | {
      domain: string;
      state: "unsized";
    };
