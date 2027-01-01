// SPEC §7 *This week and a page's screen* — the text the customer is editing: the buffer, its autosave, and what the store last said of it.
//
// A save that does not land loses nothing: only the customer's own discard replaces the buffer, with the text as they
// opened it. "Saved" is said only after the store answered.
"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { AUTOSAVE_DEBOUNCE_MS } from "@/lib/config/constants";
import { NO_CHECKS, type RecordedChecks } from "@/lib/generate/rules/types";
import { sameFaq } from "@/lib/publish/render/faq";
import { fill } from "@/lib/presentation/copy/fill";
import { say } from "../../../../_toast/say";
import { formatTime } from "@/lib/presentation/format";
import { claimAfterSave } from "./claim";
import type { ClaimState, DraftView } from "./model";
import { draftStore, REFUSED_COPY_KEY, type SaveBody, type SavedCheck, type SaveRefusal } from "./save";
import { useDebounced } from "./useDebounced";
import type { DraftWords } from "./words";

/** The fields the customer edits, as one value. */
type DraftText = Omit<SaveBody, "draftId">;

export function sameText(a: DraftText, b: DraftText): boolean {
  return (
    a.title === b.title &&
    a.bodyMd === b.bodyMd &&
    a.description === b.description &&
    sameFaq(a.faq, b.faq)
  );
}

/** The words a save sends: an emptied title is the last saved one, as the store keeps it. */
function titled(text: DraftText, saved: DraftText): DraftText {
  return text.title.trim() === "" ? { ...text, title: saved.title } : text;
}

/** What the last check found, and the text it found it on. */
interface Checked extends SavedCheck {
  text: DraftText;
}

/** Text that left the screen before a save of it landed, with the stored text it was typed over. */
const left = new Map<string, { text: DraftText; over: DraftText }>();

export interface DraftBuffer {
  text: DraftText;
  /** The buffer differs from the text the store last confirmed. */
  unsaved: boolean;
  /** Why the last save was refused, until something is typed. */
  refused: SaveRefusal | null;
  savedAt: Date | null;
  /** The title a save stores, which every line but the field itself shows. */
  title: string;
  /** The title field is empty, or went back to the last saved title. */
  titleKept: boolean;
  claim: ClaimState;
  recordedChecks: RecordedChecks;
  /** The last checked text breaks a page rule, so the page is held until a save passes. */
  rulesFailed: boolean;
  /** This very text was checked and may publish. */
  passed: boolean;
  /** The version a live page's edit wrote, once the customer is done and nothing is unsaved. */
  openVersion: string | null;
  edit: (change: Partial<DraftText>) => void;
  flush: () => void;
  /** The editor opens on this text. */
  open: () => void;
  discard: () => void;
  /** The customer left the editor: answers with the product's one toast. */
  finish: () => void;
}

export function useDraftText(view: DraftView, words: DraftWords): DraftBuffer {
  const read: DraftText = {
    title: view.title,
    bodyMd: view.bodyMd,
    description: view.description,
    faq: view.faq,
  };
  const [text, setText] = useState<DraftText>(() => {
    const kept = left.get(view.draftId);
    return kept !== undefined && sameText(kept.over, read) ? kept.text : read;
  });
  /** What *Discard Changes* goes back to: the text the store held as the editor opened, whatever was saved since. */
  const [opened, setOpened] = useState<DraftText>(read);
  /** The text the store last confirmed: only a successful save moves it. */
  const [savedText, setSavedText] = useState<DraftText>(read);
  /** The re-check the store last reported, starting from what was read. */
  const [checked, setChecked] = useState<Checked>({
    text: read,
    claim: view.claim,
    recordedChecks: view.recordedChecks,
    rulesFailed: view.rulesFailed,
    passed: view.passed,
  });
  /** Both are set only from what the store answered; a save in flight is derived, so the line never claims a call that
   *  did not go out. */
  const [savedAt, setSavedAt] = useState<Date | null>(view.lastSavedAt);
  const [refused, setRefused] = useState<SaveRefusal | null>(null);
  /** A live page's edit saves as a new version, whose screen this one then becomes. */
  const liveEdit = view.live?.edit?.kind === "editor";
  const [newVersion, setNewVersion] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  /** The live edit's first save took its version into review. */
  const enteredRef = useRef(false);

  const [titleKept, setTitleKept] = useState(false);
  const kept = titled(text, savedText);
  const unsaved = !sameText(kept, savedText);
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
            // The words typed after the first save belong to the version it wrote.
            const target = result.changed ? result.draftId : view.draftId;
            left.delete(view.draftId);
            left.set(target, { text: held, over: next });
            void (result.changed ? draftStore.save({ draftId: target, ...held }) : draftStore.saveLive({ draftId: target, ...held })).then((late) => {
              if (late.ok) left.delete(target);
              else refusal(late.refused);
            });
          }
          if (result.ok) {
            if (result.changed) {
              versionRef.current = result.draftId;
              enteredRef.current = result.state === "in_review";
              setNewVersion(result.draftId);
              setSavedAt(new Date());
              // A first save that is held says so at once, as every later one does.
              if (result.check !== null) setChecked({ text: next, ...result.check });
            }
            confirmed(next);
            if (answerSaveRef.current) {
              answerSaveRef.current = false;
              if (result.changed && result.state === "in_review") say(words["draft.edit.entered-review"], "ok");
              else say(fill(words["draft.edit.saved"], { at: formatTime(new Date(), view.timeZone) }), "ok");
            }
            return;
          }
          refusal(result.refused);
        });
        return;
      }
      void draftStore
        .save({ draftId: versionRef.current ?? view.draftId, ...next })
        .then((result) => {
          // Last write wins: what came back is the draft, and nothing is
          // merged into the buffer. A refusal moves nothing at all.
          if (result.ok) {
            confirmed(next);
            setSavedAt(result.savedAt);
            setChecked({
              text: next,
              claim: result.claim,
              recordedChecks: result.recordedChecks,
              rulesFailed: result.rulesFailed,
              passed: result.passed,
            });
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
          refusal(result.refused);
        })
        .catch(() => refusal("store_unavailable"));
      function confirmed(stored: DraftText): void {
        for (const id of [view.draftId, versionRef.current ?? view.draftId]) if (sameText(left.get(id)?.text ?? stored, stored)) left.delete(id);
        setSavedText(stored);
        setRefused(null);
      }
      function refusal(why: SaveRefusal): void {
        setRefused(why);
        if (!answerSaveRef.current && !leftRef.current) return;
        answerSaveRef.current = false;
        say(words[REFUSED_COPY_KEY[why]], "bad");
      }
    },
    [view.draftId, view.timeZone, liveEdit, words],
  );

  // One save per settled buffer, never one per keystroke.
  useEffect(() => {
    const next = titled(settled, savedText);
    if (sameText(next, savedText)) return;
    save(next);
  }, [settled, savedText, save]);

  // Leaving flushes the last buffer past the debounce; refs, because the cleanup must see the text as it stood then.
  const textRef = useRef(kept);
  const savedRef = useRef(savedText);
  useEffect(() => {
    textRef.current = titled(text, savedText);
    savedRef.current = savedText;
  }, [text, savedText]);
  useEffect(() => {
    leftRef.current = false;
    return () => {
      leftRef.current = true;
      const id = versionRef.current ?? view.draftId;
      // Nothing unsaved: words kept from an earlier visit were saved or discarded, and never come back.
      if (sameText(textRef.current, savedRef.current)) return void left.delete(id);
      left.set(id, { text: textRef.current, over: savedRef.current });
      save(textRef.current);
    };
  }, [save, view.draftId]);

  // Closing the tab cannot wait for a save, so the browser asks first.
  useEffect(() => {
    if (!unsaved) return;
    const ask = (event: BeforeUnloadEvent): void => event.preventDefault();
    window.addEventListener("beforeunload", ask);
    return () => window.removeEventListener("beforeunload", ask);
  }, [unsaved]);

  // A check's outcome stands only while the text is the text it ran against.
  const current = sameText(kept, checked.text);

  /** A keystroke is a new attempt, so a refusal of the previous text comes down. */
  const edit = (change: Partial<DraftText>): void => {
    setText((prev) => ({ ...prev, ...change }));
    if (change.title !== undefined) setTitleKept(false);
    setRefused(null);
    setDone(false);
  };
  /** Reads this render's state, not the refs: a blur can follow a keystroke before the effect that updates them. */
  const flush = (): void => {
    if (kept !== text) {
      setText(kept);
      setTitleKept(true);
    }
    if (unsaved) save(kept);
  };
  /** A save still on its way answers when it lands; a refused one says so at once; a session with nothing saved
   *  says nothing. */
  const finish = (): void => {
    setDone(true);
    if (refused !== null) {
      say(words[REFUSED_COPY_KEY[refused]], "bad");
      return;
    }
    if (unsaved) {
      answerSaveRef.current = true;
      return;
    }
    if (enteredRef.current) {
      say(words["draft.edit.entered-review"], "ok");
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
    title: kept.title,
    titleKept: titleKept || kept !== text,
    claim: current ? checked.claim : claimAfterSave(),
    recordedChecks: current ? checked.recordedChecks : NO_CHECKS,
    rulesFailed: checked.rulesFailed,
    passed: current && checked.passed,
    openVersion: unsaved || !done ? null : newVersion,
    edit,
    flush,
    open: () => {
      setOpened(savedText);
      setTitleKept(false);
    },
    discard: () => edit(opened),
    finish,
  };
}
