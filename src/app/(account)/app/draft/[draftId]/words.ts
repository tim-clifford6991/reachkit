// The page screen's client components get their sentences from here, on the server: a client module that reads the
// registry ships all of it. Each list below is typed against what its component reads, so a missing key fails the build.
import { wordsOf } from "@/lib/presentation/copy";
import { BODY_LABEL_KEYS } from "@/lib/publish/render/markdown";
import { SETTING_KEYS } from "../../settings/panel-state";
import { LABEL_KEYS } from "../../_shell/verdict";
import { ENGINE_LABEL } from "../../_shell/page-target-words";
import { SOURCES_KEYS } from "../../calendar/words";
import { PUT_BACK_KEYS, STOP_KEYS } from "../../calendar/take-down-words";
import { DRAFT_ACTION_KEYS } from "./actions";
import { CHECK_KEYS } from "./checks";
import { CLAIM_COPY_KEY } from "./claim";
import { HELD_KEY } from "./model";
import { STAGE_WORD_KEYS } from "./stage";

export const factsWords = () =>
  wordsOf([
    ...SETTING_KEYS, "settings.answer.saved-badge", "settings.business.facts.quote", "settings.business.facts.pages", "settings.business.facts.off",
    "settings.business.facts.switch-off", "settings.business.facts.switch-on", "settings.business.facts.title", "settings.business.facts.lead",
    "settings.business.facts.none",
  ]);
export type FactsWords = ReturnType<typeof factsWords>;

export const draftWords = () =>
  wordsOf([
    ...BODY_LABEL_KEYS, ...LABEL_KEYS, ...Object.values(ENGINE_LABEL), ...SOURCES_KEYS, ...STOP_KEYS, ...PUT_BACK_KEYS, ...DRAFT_ACTION_KEYS,
    ...CHECK_KEYS, ...Object.values(CLAIM_COPY_KEY), ...Object.values(HELD_KEY).filter((key) => key !== undefined), ...STAGE_WORD_KEYS,
    "draft.day.written", "draft.day.emailed", "draft.day.live", "draft.day.reading",
    "draft.links.why.buy", "draft.links.why.main", "draft.links.why.cluster", "draft.links.why.known", "draft.links.why.newer",
    "draft.links.why.fact", "draft.links.why.source", "draft.links.why.written",
    "calendar.answer.regenerate", "calendar.answer.skip", "calendar.card.new-page", "calendar.card.update", "calendar.live.showing",
    "draft.adds.ask", "draft.adds.business", "draft.adds.lead", "draft.adds.none", "draft.answer.refused", "draft.answer.veto",
    "draft.authorship.edited", "draft.back", "draft.checks.count.fixed", "draft.checks.decided", "draft.checks.more",
    "draft.checks.status.failed", "draft.checks.status.skipped", "draft.checks.status.warned", "draft.checks.title", "draft.claim.matched",
    "draft.copy.html", "draft.copy.markdown", "draft.copy.title", "draft.day.title", "draft.decide.goes-live", "draft.decide.stop-note",
    "draft.decide.stop-note.rewrite", "draft.decide.stop-note.update", "draft.decide.title", "draft.edit.back", "draft.edit.description-label",
    "draft.edit.discard", "draft.edit.done", "draft.edit.entered-review", "draft.edit.footnote", "draft.edit.rules-held", "draft.edit.saved",
    "draft.edit.saving", "draft.edit.state.edited", "draft.edit.state.unsaved", "draft.edit.title-label",
    "draft.editor.break.do-not-claim", "draft.editor.break.first-block-answers", "draft.editor.break.honest-row",
    "draft.editor.break.no-hidden-text", "draft.editor.break.no-invented-people", "draft.editor.break.no-invented-provenance",
    "draft.editor.break.no-invented-test", "draft.editor.break.no-machine-address", "draft.editor.break.no-placeholder-cell",
    "draft.editor.break.no-unsourced-testimonial", "draft.editor.break.rival-source", "draft.editor.break.traceable-numerals",
    "draft.editor.description-count", "draft.editor.format.bold", "draft.editor.format.heading", "draft.editor.format.italic",
    "draft.editor.format.link", "draft.editor.format.list", "draft.editor.format.placeholder.heading", "draft.editor.format.placeholder.label",
    "draft.editor.format.placeholder.text", "draft.editor.format.quote", "draft.editor.format.table", "draft.editor.format.title",
    "draft.editor.frame.desktop", "draft.editor.frame.phone", "draft.editor.preview.lead", "draft.editor.rules-ok", "draft.editor.tab.markdown",
    "draft.editor.tab.preview", "draft.editor.tab.search", "draft.grounded.title", "draft.ladder.ai", "draft.ladder.found", "draft.ladder.google",
    "draft.ladder.linked", "draft.ladder.live", "draft.ladder.not-yet", "draft.ladder.places", "draft.ladder.read", "draft.ladder.unmeasured",
    "draft.links.articles", "draft.links.lead", "draft.links.live", "draft.links.pending", "draft.links.removed", "draft.links.removed.site",
    "draft.links.removed.source", "draft.links.site", "draft.links.sources", "draft.links.unchecked", "draft.links.why.topic", "draft.live.band",
    "draft.live.chart", "draft.live.clicks", "draft.live.down", "draft.live.first-page", "draft.live.furthest", "draft.live.pause-lead",
    "draft.live.pause-link", "draft.live.place", "draft.live.places", "draft.live.places.one", "draft.live.same", "draft.live.since",
    "draft.live.stop-note", "draft.live.up", "draft.live.up.near", "draft.live.visits.record", "draft.live.visits.record.since",
    "draft.live.visits.unread", "draft.live.week", "draft.next.climbing", "draft.next.not_moving", "draft.next.not_moving.planned",
    "draft.next.title", "draft.next.too_early", "draft.next.unmeasured", "draft.next.working", "draft.preview.caption", "draft.put-back.until",
    "draft.rail.day", "draft.rail.today", "draft.rewriting", "draft.search-result.caption", "draft.search.query", "draft.search.rival",
    "draft.search.volume", "draft.set-aside.standard", "draft.stopped.badge", "draft.stopped.line", "draft.stopped.wordpress", "draft.tab.adds",
    "draft.tab.checks", "draft.tab.checks.name", "draft.tab.doing", "draft.tab.links", "draft.tab.page", "draft.tab.search", "draft.tab.sources",
    "draft.tabs.label", "draft.target.fix", "draft.unsaved", "draft.why.fit.answer", "draft.why.fit.helps", "draft.why.title", "draft.words",
    "overview.tile.visits.wordpress",
  ]);
export type DraftWords = ReturnType<typeof draftWords>;
