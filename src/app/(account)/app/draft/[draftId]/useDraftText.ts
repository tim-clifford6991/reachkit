// SPEC §7 *This week and a page's screen* — the text the customer is editing: the buffer, its autosave, and what the store last said of it.
//
// A save that does not land loses nothing: only the customer's own discard replaces the buffer, with the text the
// store last confirmed. "Saved" is said only after the store answered.
"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { AUTOSAVE_DEBOUNCE_MS } from "@/lib/config/constants";
import { NO_CHECKS, type RecordedChecks } from "@/lib/generate/rules/types";
import { fill } from "@/lib/presentation/copy/fill";
import { say } from "../../../../_toast/say";
import { formatTime } from "../../_shell/format";
import { claimAfterSave } from "./claim";
import type { ClaimState, DraftView } from "./model";
import { draftStore, type SaveBody } from "./save";
import { useDebounced } from "./useDebounced";
import type { DraftWords } from "./words";

/** The three fields the customer edits, as one value. */
type DraftText = Omit<SaveBody, "draftId">;

function sameText(a: DraftText, b: DraftText): boolean {
  return (
    a.title === b.title &&
    a.bodyMd === b.bodyMd &&
    a.description === b.description
  );
}

/** What the last check found, and the text it found it on. */
interface Checked {
  text: DraftText;
  claim: ClaimState;
  recordedChecks: RecordedChecks;
  rulesFailed: boolean;
}

export interface DraftBuffer {
  text: DraftText;
  /** The buffer differs from the text the store last confirmed. */
  unsaved: boolean;
  /** The last save was refused, and nothing has been typed since. */
  refused: boolean;
  savedAt: Date | null;
  claim: ClaimState;
  recordedChecks: RecordedChecks;
  /** The saved text breaks a page rule and is held until a save passes. */
  rulesFailed: boolean;
  /** The version a live page's edit wrote, once nothing is unsaved. */
  openVersion: string | null;
  edit: (change: Partial<DraftText>) => void;
  flush: () => void;
  discard: () => void;
  /** Answers *Done editing* with the product's one toast. */
  finish: () => void;
}

export function useDraftText(view: DraftView, words: DraftWords): DraftBuffer {
  const read: DraftText = {
    title: view.title,
    bodyMd: view.bodyMd,
    description: view.description,
  };
  const [text, setText] = useState<DraftText>(read);
  /** The text the store last confirmed: only a successful save moves it. */
  const [savedText, setSavedText] = useState<DraftText>(read);
  /** The re-check the store last reported, starting from what was read. */
  const [checked, setChecked] = useState<Checked>({
    text: read,
    claim: view.claim,
    recordedChecks: view.recordedChecks,
    rulesFailed: view.rulesFailed,
  });
  /** Both are set only from what the store answered; a save in flight is derived, so the line never claims a call that
   *  did not go out. */
  const [savedAt, setSavedAt] = useState<Date | null>(view.lastSavedAt);
  const [refused, setRefused] = useState(false);
  /** A live page's edit saves as a new version, whose screen this one then becomes. */
  const liveEdit = view.live?.edit?.kind === "editor";
  const [newVersion, setNewVersion] = useState<string | null>(null);

  const unsaved = !sameText(text, savedText);
  const settled = useDebounced(text, AUTOSAVE_DEBOUNCE_MS);

  /** *Done editing* was pressed with a save on its way: the save's answer answers the press. */
  const answerSaveRef = useRef(false);
  /** A live edit's save on its way, and the version it wrote, which every later save is to. */
  const liveFlightRef = useRef(false);
  const versionRef = useRef<string | null>(null);
  /** The text held back while a live save is on its way, and whether the customer has left with no pause to send it. */
  const heldRef = useRef<DraftText | null>(null);
  const leftRef = useRef(false);

  const save = useCallback(
    (next: DraftText): void => {
      if (liveEdit && versionRef.current === null) {
        // One live save at a time: a second would be refused as the version
        // the first is writing, so the next pause sends it once this lands.
        if (liveFlightRef.current) {
          heldRef.current = next;
          return;
        }
        liveFlightRef.current = true;
        void draftStore.saveLive({ draftId: view.draftId, ...next }).then((result) => {
          liveFlightRef.current = false;
          const held = heldRef.current;
          heldRef.current = null;
          if (result.ok && held !== null && leftRef.current && !sameText(held, next)) {
            void (result.changed
              ? draftStore.save({ draftId: result.draftId, ...held })
              : draftStore.saveLive({ draftId: view.draftId, ...held })
            ).catch(() => undefined);
          }
          if (result.ok) {
            if (result.changed) {
              versionRef.current = result.draftId;
              setNewVersion(result.draftId);
            }
            setSavedText(next);
            setRefused(false);
            if (answerSaveRef.current) {
              answerSaveRef.current = false;
              if (result.changed && result.state === "in_review") say(words["draft.edit.entered-review"], "ok");
              else say(fill(words["draft.edit.saved"], { at: formatTime(new Date(), view.timeZone) }), "ok");
            }
            return;
          }
          setRefused(true);
          answerRefusal();
        });
        return;
      }
      void draftStore
        .save({ draftId: versionRef.current ?? view.draftId, ...next })
        .then((result) => {
          // Last write wins: what came back is the draft, and nothing is
          // merged into the buffer. A refusal moves nothing at all.
          if (result.ok) {
            setSavedText(next);
            setSavedAt(result.savedAt);
            setChecked({
              text: next,
              claim: result.claim,
              recordedChecks: result.recordedChecks,
              rulesFailed: result.rulesFailed,
            });
            setRefused(false);
            if (result.entered) {
              // The save revalidated this route, so the stage and the window arrive from the server.
              answerSaveRef.current = false;
              say(words["draft.edit.entered-review"], "ok");
              return;
            }
            if (answerSaveRef.current) {
              answerSaveRef.current = false;
              say(fill(words["draft.edit.saved"], { at: formatTime(result.savedAt, view.timeZone) }), "ok");
            }
            return;
          }
          setRefused(true);
          answerRefusal();
        })
        .catch(() => {
          setRefused(true);
          answerRefusal();
        });
      function answerRefusal(): void {
        if (!answerSaveRef.current) return;
        answerSaveRef.current = false;
        say(words["draft.unsaved"], "bad");
      }
    },
    [view.draftId, view.timeZone, liveEdit, words],
  );

  // One save per settled buffer, never one per keystroke.
  useEffect(() => {
    if (sameText(settled, savedText)) return;
    save(settled);
  }, [settled, savedText, save]);

  // Leaving flushes the last buffer past the debounce; refs, because the cleanup must see the text as it stood then.
  const textRef = useRef(text);
  const savedRef = useRef(savedText);
  useEffect(() => {
    textRef.current = text;
    savedRef.current = savedText;
  }, [text, savedText]);
  useEffect(() => {
    leftRef.current = false;
    return () => {
      leftRef.current = true;
      if (!sameText(textRef.current, savedRef.current)) save(textRef.current);
    };
  }, [save]);

  // A check's outcome stands only while the text is the text it ran against.
  const current = sameText(text, checked.text);

  /** A keystroke is a new attempt, so a refusal of the previous text comes down. */
  const edit = (change: Partial<DraftText>): void => {
    setText((prev) => ({ ...prev, ...change }));
    setRefused(false);
  };
  /** Reads this render's state, not the refs: a blur can follow a keystroke before the effect that updates them. */
  const flush = (): void => {
    if (!sameText(text, savedText)) save(text);
  };
  /** A save still on its way answers when it lands; a refused one says so at once; a session with nothing saved
   *  says nothing. */
  const finish = (): void => {
    if (refused) {
      say(words["draft.unsaved"], "bad");
      return;
    }
    if (unsaved) {
      answerSaveRef.current = true;
      return;
    }
    if (savedAt !== null && savedAt !== view.lastSavedAt) {
      say(fill(words["draft.edit.saved"], { at: formatTime(savedAt, view.timeZone) }), "ok");
    }
  };

  return {
    text,
    unsaved,
    refused,
    savedAt,
    claim: current ? checked.claim : claimAfterSave(),
    recordedChecks: current ? checked.recordedChecks : NO_CHECKS,
    rulesFailed: current && checked.rulesFailed,
    openVersion: unsaved ? null : newVersion,
    edit,
    flush,
    discard: () => setText(savedText),
    finish,
  };
}
