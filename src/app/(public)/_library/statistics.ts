// The statistics page as data: our own counts first, then studies by others. Every count is typed
// once, from a result of `scripts/statistics.sql`, and each sentence and share is made from it.
// Each sentence carries its own sample and dates, so it can be quoted alone.

/** The day the counts were made and each study was opened on its publisher's page. It changes only when a number does. */
const CHECKED = "2026-12-29";
const DAYS = "between 17 September and 17 December 2026";

const SEARCHES = { all: 1073, answered: 908, websites: 141 } as const;
/** The answers counted, and the websites whose searches had one. */
const ANSWERS = { all: SEARCHES.answered, websites: 136, linkBusiness: 216, youtube: 561, reddit: 185, wikipedia: 69 } as const;
const LINKS = { all: 5085, offFirstPage: 3206, answers: 752, websites: 127 } as const;

const count = (n: number): string => n.toLocaleString("en-GB");
const share = (n: number, of: number): string => `${((100 * n) / of).toFixed(1)}%`;

interface Statistic {
  /** The address of the number on the page. */
  readonly id: string;
  readonly heading: string;
  readonly figure: string;
  readonly line: string;
  readonly sentence: string;
  /** Bars out of 100, each its true share. */
  readonly bars?: readonly { readonly name: string; readonly value: string; readonly amount: number }[];
}

const bar = (name: string, n: number) => ({ name, value: share(n, ANSWERS.all), amount: (100 * n) / ANSWERS.all });

const HOW_OFTEN: Statistic = {
  id: "ai-answers-shown",
  heading: "Most Searches We Checked Show an AI Answer",
  figure: share(SEARCHES.answered, SEARCHES.all),
  line: "We chose the searches and most of the websites. This is not Google’s overall rate.",
  sentence: `Google showed an AI answer on ${count(SEARCHES.answered)} of ${count(SEARCHES.all)} searches (${share(SEARCHES.answered, SEARCHES.all)}) that ReachKit checked for ${SEARCHES.websites} websites ${DAYS}.`,
};

const FOUND: readonly Statistic[] = [
  {
    id: "business-linked",
    heading: "About 1 in 4 AI Answers Link the Business",
    figure: share(ANSWERS.linkBusiness, ANSWERS.all),
    line: "The searches were chosen to fit each business. This is not Google’s overall rate.",
    sentence: `ReachKit read ${count(ANSWERS.all)} Google AI answers for ${ANSWERS.websites} websites ${DAYS}, and ${ANSWERS.linkBusiness} of them (${share(ANSWERS.linkBusiness, ANSWERS.all)}) linked to the website being checked.`,
  },
  {
    id: "links-off-first-page",
    heading: "Most Links Skip Google’s First Page",
    figure: share(LINKS.offFirstPage, LINKS.all),
    line: "A website can be linked without being on the first page.",
    sentence: `Of ${count(LINKS.all)} website links in ${LINKS.answers} Google AI answers, ${count(LINKS.offFirstPage)} (${share(LINKS.offFirstPage, LINKS.all)}) went to websites that were not on Google’s first page for the same search, in ReachKit’s checks for ${LINKS.websites} websites ${DAYS}.`,
  },
  {
    id: "sites-linked-most",
    heading: "YouTube Is Linked Often",
    figure: share(ANSWERS.youtube, ANSWERS.all),
    line: "One answer can link to several websites.",
    sentence: `Of ${count(ANSWERS.all)} Google AI answers that ReachKit read for ${ANSWERS.websites} websites ${DAYS}, ${ANSWERS.youtube} (${share(ANSWERS.youtube, ANSWERS.all)}) linked to YouTube, ${ANSWERS.reddit} (${share(ANSWERS.reddit, ANSWERS.all)}) to Reddit and ${ANSWERS.wikipedia} (${share(ANSWERS.wikipedia, ANSWERS.all)}) to Wikipedia.`,
    bars: [bar("YouTube", ANSWERS.youtube), bar("Reddit", ANSWERS.reddit), bar("Wikipedia", ANSWERS.wikipedia)],
  },
];

export const STATISTICS = {
  path: "/ai-search-statistics",
  title: "AI Search Statistics: What We Measured",
  description:
    "How often Google shows an AI answer, which websites it links to, and how we counted. Our own numbers first, then checked studies.",
  lead: "Google now writes its own answer to many searches. We counted how many, and which websites those answers link to.",
  checked: CHECKED,
  howOften: HOW_OFTEN,
  found: {
    heading: "What We Found",
    line: "We chose most of these websites ourselves, so they are not a random sample.",
    items: FOUND,
  },
  others: {
    heading: "What Others Found",
    line: "Each study chose its own searches, so its numbers can differ from ours.",
    items: [
      {
        sentence:
          "Pew Research Center found that people clicked a normal search result on 8% of visits to Google pages with an AI answer, and on 15% of visits to pages without one, in 68,879 searches by 900 US adults, March 2025.",
        label: "Pew Research Center: Google users are less likely to click on links when an AI summary appears in the results",
        href: "https://www.pewresearch.org/short-reads/2025/07/22/google-users-are-less-likely-to-click-on-links-when-an-ai-summary-appears-in-the-results/",
      },
      {
        sentence:
          "Ahrefs found that an AI answer goes with a 58% lower click rate for the page in first place, in 300,000 searches, December 2025.",
        label: "Ahrefs: AI Overviews Reduce Clicks by 58%",
        href: "https://ahrefs.com/blog/ai-overviews-reduce-clicks-update/",
      },
      {
        sentence:
          "Ahrefs found that 38% of the pages linked in Google’s AI answers were also in the first ten places on the results page, in 863,000 searches, published March 2026.",
        label: "Ahrefs: 38% of AI Overview Citations Pull From The Top 10",
        href: "https://ahrefs.com/blog/ai-overview-citations-top-10/",
      },
      {
        sentence:
          "Semrush found that Google showed an AI answer on 15.69% of searches, down from 24.61% in July 2025, in more than 10 million searches, November 2025.",
        label: "Semrush: AI Overviews’ Impact on Search in 2025",
        href: "https://www.semrush.com/blog/semrush-ai-overviews-study/",
      },
      {
        sentence:
          "BrightLocal found that 45% of consumers use ChatGPT or other AI tools for local business recommendations, up from 6% a year earlier, in a survey of 1,002 US adults, published February 2026.",
        label: "BrightLocal: Local Consumer Review Survey 2026",
        href: "https://www.brightlocal.com/research/local-consumer-review-survey/",
      },
    ],
  },
  method: {
    heading: "How We Counted",
    items: [
      "We read Google’s AI answers only, not ChatGPT’s or any other.",
      "We chose most of the websites. People entered the rest.",
      "We chose searches that fit each business.",
      "Most websites were checked for the US or the UK.",
      "Each search is counted once per country.",
      "The first page means Google’s first ten normal results.",
      "A business mentioned without a link does not count as linked.",
      "We left out results we could not read, and we name no website we checked.",
    ],
  },
} as const;
