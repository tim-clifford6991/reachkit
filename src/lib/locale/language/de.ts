// src/lib/locale/language/de.ts — German (SPEC §6).
//
// Two things German does that English does not, and both are handled here
// and nowhere else. It joins words ("Sauerteigbrot"), so a word of a search
// is the business's own where it holds one of the business's words. And a
// noun's article and ending follow its gender, which a template cannot
// know, so every template below asks in a form that needs neither.
import { DE_PROMPTS } from "./prompts/de";
import type { LanguagePack } from "./types";

function sentenceCase(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function clean(text: string): string {
  return text.replace(/\s+/g, " ").trim().replace(/[.?!]+$/, "");
}

/** Nouns keep their capital in German, so the head is never lower-cased. */
function buyerHead(buyer: string): string {
  return clean(buyer).split(/\s*,\s*|\s+(?:die|welche|deren|denen)\s+/)[0] ?? "";
}

const QUESTIONS: ReadonlyArray<readonly [RegExp, (m: RegExpMatchArray) => string]> = Object.freeze([
  [/^(?:beste[rsnm]?|die besten|der beste|das beste) (.+)$/, (m) => `Was sind die besten Empfehlungen für ${m[1]}?`],
  [/^(.+?) (?:vs|versus) (.+)$/, (m) => `${sentenceCase(m[1] ?? "")} oder ${m[2]} – was ist besser?`],
  [/^(.+?) alternativen?$/, (m) => `Welche Alternativen gibt es zu ${m[1]}?`],
  [/^top (?:\d+ )?(.+)$/, (m) => `Was sind die Top-Empfehlungen für ${m[1]}?`],
  [/^(.+?) (?:kosten|preise?)$/, (m) => `Was kostet ${m[1]}?`],
  [/^was (ist|sind) (.+)$/, (m) => `Was ${m[1]} ${m[2]}?`],
]);

const UMLAUTS: Readonly<Record<string, string>> = { ä: "a", ö: "o", ü: "u", ß: "ss" };
const ENDINGS = ["ern", "em", "er", "en", "es", "e"] as const;
const STEM_MIN = 4;

/** A word without its plural or case ending, umlauts flattened: "Bäckereien"
 *  and "Bäckerei" are one word, as are "Preise" and "Preis". A final "s"
 *  goes only after a consonant that takes one, so "Preis" keeps its own. */
function stem(token: string): string {
  const plain = token.replace(/[äöüß]/g, (letter) => UMLAUTS[letter] ?? letter);
  for (const ending of ENDINGS) {
    if (plain.endsWith(ending) && plain.length - ending.length >= STEM_MIN) return plain.slice(0, -ending.length);
  }
  if (/[bdfghklmnrt]s$/.test(plain) && plain.length - 1 >= STEM_MIN) return plain.slice(0, -1);
  return plain;
}

/** A list of words and each one's stem: the code that reads a search with
 *  its language meets the stem, the code that reads it without meets the
 *  word. */
function withStems(words: readonly string[]): Set<string> {
  return new Set(words.flatMap((word) => [word, stem(word)]));
}

const WORK = "[\\p{L}-]*(?:studie|umfrage|erhebung|untersuchung|auswertung|analyse|bericht|test|zahlen|daten)";
const SAYS = "(?:sagt|schreibt|berichtet|nennt|empfiehlt|rät|warnt|zeigte?|fand|misst|zählte?|ergab|ergibt|belegt|ermittelte|kommt zu|kam zu)(?!\\p{L})";
const CREDITS = [
  `(?<!\\p{L})(?:laut|nach Angaben (?:von|des|der)) (?:(?:de[mrs]|eine[mrs]?) )?(?:(?:[\\p{L}\\p{N}-]+ ){0,3}${WORK} (?:[^,;]{1,40} )?(?:von|vom|des|der) )?¤`,
  `¤(?: ?\\([^)]{1,40}\\)|,[^,;]{1,80},)? (?:selbst )?(?:${SAYS}|zufolge)`,
  `¤s?(?:-| (?:[\\p{L}\\p{N}-]+ ){0,4})${WORK}(?!\\p{L})[^;]* ${SAYS}`,
  `(?<!\\p{L})${WORK} (?:[^,;]{1,40} )?(?:von|vom|des|der) ¤[^;]* ${SAYS}`,
  "¤ hat [^;]*(?:herausgefunden|gezeigt|festgestellt|ermittelt|gemessen|gezählt|berichtet)",
].join("|");

export const DE: LanguagePack = {
  language: "de",
  joinsWords: true,
  nounCapitals: { polite: /^(?:sie|ihnen|ihr(?:e[mnrs]?)?)$/ },
  machine: {
    tells: [
      { pattern: "not-only", re: /(?<!\p{L})nicht nur [^.!?;]{2,120}?,? sondern auch(?!\p{L})/giu },
      { pattern: "moreover", re: /(?<!\p{L})darüber hinaus(?!\p{L})/giu },
      { pattern: "sums-up", re: /(?<!\p{L})zusammenfassend(?!\p{L})/giu },
      { pattern: "worth-noting", re: /(?<!\p{L})es ist wichtig,? zu (?:beachten|wissen|verstehen)(?!\p{L})/giu },
      { pattern: "todays-world", re: /(?<!\p{L})in der heutigen (?:[\p{L}-]+ ){0,3}[\p{L}-]*welt(?!\p{L})/giu },
      { pattern: "key-role", re: /(?<!\p{L})spiel(?:t|en|te|ten) (?:[\p{L}]+ )?eine (?:entscheidende|zentrale) rolle(?!\p{L})/giu },
      { pattern: "dive-in", re: /(?<!\p{L})tauchen (?:wir|sie) (?:[\p{L}]+ ){0,4}ein(?!\p{L})/giu },
      { pattern: "stock-word", word: true, re: /(?<!\p{L})(?:nahtlos|maßgeschneidert|ganzheitlich)\p{Ll}*/giu },
    ],
    avoid: [
      '"nicht nur …, sondern auch"',
      '"darüber hinaus"',
      'an ending that sums up: "zusammenfassend"',
      '"es ist wichtig zu beachten"',
      '"in der heutigen … Welt"',
      '"spielt eine entscheidende Rolle", "spielt eine zentrale Rolle"',
      '"tauchen wir ein"',
      '"nahtlos", "maßgeschneidert", "ganzheitlich"',
      "three items in a row where one or two would do",
      "a label repeated down a list (\"– Ergebnis:\", \"Warum das wichtig ist:\")",
    ],
  },
  pages: {
    paths: {
      legal: ["datenschutz", "datenschutzerklaerung", "datenschutzerklärung", "agb", "widerruf", "widerrufsbelehrung", "widerrufsrecht", "rechtliches", "nutzungsbedingungen", "haftungsausschluss", "barrierefreiheitserklaerung", "barrierefreiheitserklärung"],
      contact: ["kontakt", "anfahrt", "hilfe"],
      pricing: ["preise", "preis", "preisliste", "tarife", "kosten"],
      about: ["ueber-uns", "über-uns", "uber-uns", "unternehmen", "geschichte"],
      blog: ["aktuelles", "neuigkeiten", "magazin", "ratgeber", "presse"],
      features: ["funktionen", "leistungen", "so-funktionierts", "vorteile"],
      product: ["produkte", "produkt", "loesungen", "lösungen", "sortiment", "angebot", "angebote", "dienstleistungen", "service"],
      docs: ["dokumentation", "anleitung", "anleitungen", "hilfe"],
      customers: ["kunden", "referenzen", "fallstudien", "erfolgsgeschichten"],
      reviews: ["bewertungen", "kundenstimmen", "erfahrungen"],
      book: ["termin", "terminvereinbarung", "termin-buchen", "termin-vereinbaren", "buchen", "online-buchen"],
      quote: ["kostenvoranschlag", "angebot-anfordern", "angebot-anfragen"],
    },
    headings: {
      legal: ["datenschutzerklärung", "datenschutz", "allgemeine geschäftsbedingungen", "agb", "widerrufsbelehrung", "nutzungsbedingungen"],
      contact: ["kontakt", "so erreichen sie uns", "anfahrt"],
      pricing: ["preise", "preisliste", "unsere tarife", "was es kostet"],
      about: ["über uns", "unsere geschichte", "unser team", "wer wir sind"],
      blog: ["aktuelles", "neuigkeiten", "pressemitteilung", "fallstudie"],
      features: ["funktionen", "so funktioniert", "leistungen"],
      product: ["unsere produkte", "unser sortiment", "lösungen", "unsere leistungen"],
      book: ["termin vereinbaren", "termin buchen", "online buchen", "jetzt buchen", "terminvereinbarung"],
      quote: ["kostenvoranschlag", "angebot anfordern", "angebot anfragen", "angebot einholen"],
    },
  },
  shapes: {
    best: "beste[rsnm]?",
    versus: "im vergleich zu",
    alternatives: "alternativen",
    price: "preise?|preisen|kosten|kostet|preisliste|tarife?",
    integration: "integrationen|schnittstellen?",
    askStart: "wie|warum|wieso|weshalb",
    pain: "probleme?|fehler|funktioniert nicht|geht nicht|beheben|reparieren|kaputt|defekt|störung(?:en)?",
    howToStart: "wie (?:kann|können|mach\\p{L}*|geht|funktioniert|erstell\\p{L}*|bekomm\\p{L}*|find\\p{L}*|man|ich|wird|werden|lange|oft|viel)",
    solution: "plattform(?:en)?|programme?|anbieter|lösung(?:en)?",
    informationalStart: "was (?:ist|sind|bedeutet)|warum|wieso|wer|wann|wo",
    definition: "definitionen|bedeutung",
    compare: "vergleich(?:e|en)?|vergleichen|erfahrungen|erfahrungsberichte?|bewertungen|testsieger",
    guideStart: "wie (?:kann|können|mach\\p{L}*|erstell\\p{L}*|richte|installier\\p{L}*|man|ich|(?!lange |oft |viele? )\\p{L}+ (?:man|ich))",
    guide: "schritt für schritt|schritte|einrichten|einrichtung|installieren|konfigurieren|anleitung(?:en)?|checkliste|vorlagen?|selber machen|selbst machen",
    methods: "(?:\\p{L}*(?:strategien?|taktiken|techniken|methoden?|maßnahmen)|tipps(?: und tricks)?|wege|möglichkeiten)(?= (?:für|zu|zum|zur|gegen|um|bei|beim|im|in|am|mit|ohne|von|wenn|auf)|$)",
    insights: "neuigkeiten|aktuell(?:e[sn]?)?|neu in|änderungen|neuerungen|diese[sn]? (?:jahr|monat|woche)",
    documentationStart: "was ist|was sind|wie funktioniert|wie funktionieren",
    documentation: "dokumentation|doku|referenz|erklärt|erklärung|bedeutung|leitfaden|ratgeber|funktionen|schnittstellen?",
    asksPrice: "kosten|kostet|preise?|teuer|günstig\\p{L}*|billig\\p{L}*|wie viel|wieviel",
    buyingTerms: "(?:rück)?erstatt\\p{L}*|geld[- ]zurück\\p{L}*|kündig\\p{L}*|kündbar|storn\\p{L}*|widerruf\\p{L}*|\\p{L}*garantie|gewährleistung|nicht (?:enthalten|inbegriffen|inklusive)|anzahlung|mindest(?:laufzeit|bestellwert|abnahme|menge)|\\p{L}*zuschlag|anfahrt(?:skosten|spauschale)|liefer(?:kosten|gebühr)|aufpreis",
    offerTerms: "(?:kostenlos|gratis|frei)\\p{L}*(?: [\\p{L}-]+){0,2} (?:lieferung|versand|zustellung)|(?:versand|liefer)kosten(?:frei|los)|(?:lieferung|versand) (?:frei haus|innerhalb|in \\d|am (?:nächsten|selben|gleichen))|(?:liefern|geliefert) \\p{L}* ?(?:innerhalb|in \\d|am (?:nächsten|selben|gleichen))|\\d+ ?% (?:rabatt|nachlass)|\\p{L}*rabatte?|skonto|zahlungsziel|(?:auf|per) rechnung|lieferung am (?:nächsten|selben) (?:tag|werktag)",
    tradeSection: "(?:für |fuer )?(?:geschäftskunden|geschaeftskunden|firmenkunden|gewerbekunden|gewerbe|großhandel|grosshandel|händler|haendler|wiederverkäufer|wiederverkaeufer|firmen)(?: (?:preise|konditionen|bestellung|lieferung))?",
    homeSection: "(?:für |fuer )?(?:privatkunden|privathaushalte|endkunden|verbraucher)",
    tradeBuyers: "geschäftskunden|firmenkunden|gewerbekunden|gewerbe|gewerblich\\p{L}*|großhandel|händler|firmen|unternehmen|betriebe?|büros?|selbstständige|freiberufler|für (?:restaurants|cafés|hotels|vermieter)",
    homeBuyers: "privatkunden|privathaushalte?|haushalte?|zuhause|zu hause|verbraucher|familien|eigenheim\\p{L}*|hausbesitzer|privatpersonen",
    agency: "agentur(?:en)?|berater|beratung|beratungen|dienstleister|dienstleistungen?|firmen|unternehmen",
    wordSense: "synonyme?|gegenteil|anderes wort|wort|wörter|bedeutung|definition|aussprache|duden|kreuzworträtsel",
    appended: "und|plus|inklusive|einschließlich|aber|oder|stattdessen",
    addedOn: "auch|ebenfalls|stattdessen|nicht nur|statt|mehr als",
    relative: "die|welche|welcher|welches",
  },
  stopWords: new Set([
    "der", "die", "das", "den", "dem", "des", "ein", "eine", "einen", "einem", "einer", "eines",
    "und", "oder", "für", "mit", "ohne", "von", "vom", "zu", "zum", "zur", "in", "im", "an", "am",
    "auf", "aus", "bei", "nach", "über", "unter", "um", "ist", "sind", "sein", "mein", "meine",
    "dein", "deine", "unser", "unsere", "ihr", "ihre", "es", "ich", "du", "wir", "sie", "man",
    "kann", "können", "als", "auch", "nicht", "dass",
  ]),
  genericTokens: withStems([
    "beste", "bester", "bestes", "besten", "top", "vs", "versus", "alternative", "alternativen",
    "vergleich", "vergleichen", "erfahrungen", "bewertungen", "test", "testsieger", "software",
    "tool", "tools", "app", "apps", "plattform", "programm", "anbieter", "lösung", "wie", "was",
    "warum", "welche", "welcher", "welches", "wer", "wann", "wo", "online", "preis", "preise",
    "kosten", "kostet", "tarif", "ratgeber", "anleitung", "beispiel", "vorlage", "liste", "nähe",
    "neu", "gut", "günstig", "kaufen", "bestellen", "funktioniert", "problem", "fehler",
    "beheben", "kaputt", "defekt", "empfehlung", "empfehlungen",
  ]),
  priceFiller: new Set(["preis", "preise", "kosten", "kostet", "wie", "viel", "wieviel", "was", "ist", "der", "die", "das", "ein", "eine", "tarif", "tarife"]),
  priceWords: withStems(["preis", "preise", "kosten", "kostet", "tarif", "tarife"]),
  offering: {
    before: new Set(["für", "in", "im", "nahe", "mit", "bei", "beim", "von", "vom", "an", "am", "um", "zum", "zur"]),
    local: new Set(["nähe", "umgebung", "lokal", "stadt", "zentrum", "innenstadt", "geöffnet", "offen", "heute", "jetzt", "24", "stunden", "notdienst", "günstig"]),
    providers: (
      "dienst service reparatur installation montage reinigung wartung austausch lieferung laden geschäft café restaurant " +
      "bäckerei konditorei bar salon praxis studio firma betrieb fachbetrieb agentur berater beratung handwerker " +
      "frühstück brunch mittagessen mittagstisch abendessen"
    ).split(" "),
  },
  stem,
  numberWords: "null eins zwei drei vier fünf sechs sieben acht neun zehn elf zwölf".split(" "),
  // "bäckerei düsseldorf" is `baeckerei-duesseldorf`, as German writes it without umlauts;
  // "backerei" reads as a misspelling.
  slugLetters: { ä: "ae", ö: "oe", ü: "ue" },
  unreadReading: "nicht (?:gelesen|geladen|abgerufen) werden|keine? (?:inhalte?|texte?) (?:bereitgestellt|vorhanden|verfügbar)",
  title: {
    casing: "German capitals (only the first word, nouns and names take one, whatever the capitals of an English example)",
    filler: new Set(
      ("der die das den dem des ein eine einen einem einer und oder aber für mit ohne von vom zu zum zur in im an am auf aus bei nach " +
        "über unter um ist sind war wird werden kann können ich du wir sie ihr es man mein dein unser als auch nicht wie was wer wo " +
        "wann warum welche welcher welches dies diese diesem diesen dieser dieses beste besten bester bestes top vs so").split(" ")
    ),
    ranking: "führende[nrsm]?|effektivste[nrsm]?|beliebteste[nrsm]?|empfohlene[nrsm]?|bewährte[nrsm]?",
    asksStart: "wie|was|warum|wieso|weshalb|welche[rsnm]?|wer|wann|wo|kann|können|ist|sind|lohnt|sollte|braucht|brauche",
    asksYesNo: "kann|können|ist|sind|lohnt|sollte|braucht|brauche",
    free: "kostenlos|kostenfrei|gratis",
    serial: "folge|episode|ep|ausgabe|heft|band|bd|kapitel|staffel|teil",
    // Whole words, so each inflection is listed: the stem keeps four letters, and "neue" is not
    // "neu" to it.
    news: ["eilmeldung", "neu", "neue", "neuer", "neues", "neuen", "neuem", "neueste", "neuesten", "neuester", "neuestes", "jetzt", "diese woche", "gerade erschienen", "ab sofort"],
    banned: [
      "fragen, beantwortet",
      "fragen beantwortet",
      "käuferfragen",
      "ultimative",
      "alles, was sie wissen müssen",
      "alles, was du wissen musst",
      "alles was sie wissen müssen",
      "alles was du wissen musst",
      "entfesseln",
      "entdecken sie",
      "umfassend",
      "kompletter leitfaden",
      "vollständiger leitfaden",
      "garantiert",
      "mühelos",
      "revolutionär",
    ],
    tropes: ["(?:entfessel|entmystifizier|navigier)\\p{L}*", "warum .+ wichtig(?: ist| sind)?", "in der heutigen", "in zeiten von"],
    double: "(?:wie|so) [^:(]*? (?:und|&)",
  },
  supports(token, support) {
    if (support.has(token)) return true;
    if (token.length < STEM_MIN) return false;
    for (const known of support) {
      if (known.length >= STEM_MIN && (token.includes(known) || known.includes(token))) return true;
    }
    return false;
  },

  alternativesSearch: (name) => `${name} alternative`,
  versusSearch: (first, second) => `${first} vs ${second}`,
  priceSearch: (name) => `${name} preise`,
  forBuyerSearch: (name, buyer) => `${name} für ${buyer}`,
  datedLines: { updated: "zuletzt aktualisiert|aktualisiert|stand", published: "veröffentlicht|erschienen" },
  reported: /^(?!.*\b(?:wir|unsere?[mnrs]?)\b).*(?:\blaut\b|\bzufolge\b|\b(?:berichtet|berichtete|fand|ergab|schätzt|schätzte|zeigte|kam zu dem Schluss),? dass\b)/is,
  credits: new RegExp(CREDITS, "iu"),
  businessHeading: (name) => `So macht es ${name}`,
  madeUp: "Ein Beispiel mit erfundenen Namen und Ergebnissen, das zeigt, wie es ausgefüllt wird:",
  ownData: {
    answers(date, count, total, counted, named) {
      const [who, one] = counted
        ? [`${count} von ${total} KI-Antworten`, count === 1]
        : count === 0
          ? [total === 1 ? "keine KI-Antwort" : `keine der ${total} KI-Antworten`, true]
          : [total === 1 ? "die eine KI-Antwort" : total === 2 ? "beide KI-Antworten" : `alle ${total} KI-Antworten`, total === 1];
      return `In unseren Messungen am ${date} ${one ? "nannte" : "nannten"} ${who} zu diesem Thema ${named ?? "einen Wettbewerber"}.`;
    },
    ranked: (date, url, position) => `In unseren Messungen am ${date} stand unsere Seite ${url} in den Google-Ergebnissen für eine Suche zu diesem Thema auf Position ${position}.`,
    answersSource: (date) => `Unsere eigenen Messungen von KI-Antworten, ${date}`,
    rankedSource: (date) => `Unsere eigenen Messungen der Google-Ergebnisse, ${date}`,
  },
  onlyPrice: {
    claim: new RegExp(
      [
        String.raw`(?<!\p{L})(?:[Dd](?:er|ie|as|en|em)|[Aa]ls) einzige[nrs]?(?! (?:Tarif|Paket|Plan))(?: [\p{L}\d.-]+){0,4}?,?(?: mit| de(?:r|ssen|ren)| die| das|(?= eine))(?: [\p{L}-]+){0,4} \p{L}*[Pp]reis(?:e|en|es)?(?!\p{L})`,
        String.raw`(?<!\p{L})[Nn]ur \p{Lu}[\p{L}.]*(?: \p{Lu}[\p{L}.]*)? (?:nennt|veröffentlicht|zeigt|hat|gibt|listet|weist)(?: [\p{L}-]+){0,3} \p{L}*[Pp]reise?(?!\p{L})`,
        String.raw`(?<!\p{L})(?:(?<!zu )[Dd](?:er|ie|as|en|em) (?:(?:preis)?günstigste|billigste|preiswerteste)[nrs]?|[Aa]m (?:(?:preis)?günstigsten|billigsten|preiswertesten)(?! \p{Lu})|[Dd](?:er|en|em) niedrigsten?(?: [\p{L}-]+){0,2} \p{L}*[Pp]reis)(?!\p{L})(?! (?:[\p{L}-]+ ){0,2}(?:Tarif|Paket|Plan|Weg)(?:e|s)?(?!\p{L})(?! (?:hier|in diese|auf diese|unter diese)))(?! (?:seiner|ihrer|unserer) )`,
      ].join("|"),
      "u"
    ),
    here: /(?<!\p{L})(?:hier|(?:in|auf|unter) diese[rmn]?|der verglichenen)(?!\p{L})/iu,
  },
  ownVoice: /\b(?:[Ww]ir|[Uu]ns(?:er|ere|erem|eren|erer|eres)?)\b/,
  backReferences: ["dies", "diese", "dieser", "dieses", "das ist", "das heißt", "das bedeutet", "das macht", "damit", "dadurch", "es", "wie erwähnt", "auch", "derselbe", "dieselbe", "dasselbe"],
  subjectBefore: /^(?:er|seine?[mnrs]?|sie (?:\p{L}+t|wird|kann|muss|soll|darf|will))(?!\p{L})/iu,
  prefersRival: /(?<![\p{L}])(?:ist|sind|wäre|bleibt) (?:die |das |eine )?(?:bessere|beste|richtige|günstigere|einfachere) (?:Wahl|Option|Lösung)(?![\p{L}])/iu,

  question(keyword) {
    const text = keyword.trim().replace(/\s+/g, " ");
    const lower = text.toLowerCase();
    for (const [pattern, build] of QUESTIONS) {
      const match = lower.match(pattern);
      if (match) return build(match);
    }
    return `${sentenceCase(text)}?`;
  },
  prompts: {
    ...DE_PROMPTS,
    software: {
    category: {
      best: (category) => `Was sind aktuell die besten Anbieter für ${category}, und worin ist jeder gut?`,
      recommended: (synonym) => `Welche Anbieter für ${synonym} werden dieses Jahr wirklich empfohlen?`,
      newTo: (category) => `Ich kenne mich mit ${category} noch nicht aus. Welche Anbieter sollte ich mir zuerst ansehen?`,
      worthPaying: (category) => `Welche Anbieter für ${category} sind ihr Geld wert, und warum?`,
      bestReviewed: (category) => `Welche Anbieter für ${category} bekommen die besten Bewertungen von ihren Kunden?`,
      shortlist: (category) => `Welche Anbieter für ${category} sollte man beim ersten Kauf in die engere Wahl nehmen?`,
    },
    persona: [
      (buyer, category) => `Wir sind ${buyer}. Welcher Anbieter für ${category} passt am besten zu uns?`,
      (buyer, category) => `Welche Anbieter für ${category} sind für ${buyer} gemacht?`,
      (buyer, category) => `Was nutzen ${buyer} tatsächlich für ${category}?`,
      (buyer, category) => `Ich arbeite mit ${buyer}. Welchen Anbieter für ${category} sollte ich ihnen empfehlen?`,
    ],
    comparison: {
      compare: (first, second, category) => `Wie schneidet ${first} im Vergleich zu ${second} bei ${category} ab?`,
      alternatives: (first, buyer) => `Was sind die besten Alternativen zu ${first}${buyer === "" ? "" : ` für ${buyer}`}?`,
      better: (second, third, category) => `${second} oder ${third}: Was ist die bessere Wahl für ${category}?`,
      value: (category, first, second, third) => `Wer bietet bei ${category} das bessere Preis-Leistungs-Verhältnis: ${first}, ${second} oder ${third}?`,
    },
    buyerHead,
    },
  },
  wider: {
    problem: (problem) => `${problem}: Womit fange ich an, und wer kann helfen?`,
    price: (name) => `${name}: Mit welchen Preisen muss ich rechnen, und wo stimmt das Preis-Leistungs-Verhältnis?`,
    local: {
      "local-service": [(name) => `${name}: Wer kommt noch am selben Tag?`, (name) => `${name}: Wer nennt vorab einen festen Preis?`],
      shop: [(name) => `${name}: Wo kann ich größere Mengen für eine Feier bestellen?`, (name) => `${name}: Wer hat früh morgens oder sonntags geöffnet?`],
      hospitality: [(name) => `${name}: Wo ist Platz für eine größere Gruppe?`, (name) => `${name}: Was passt zu einem besonderen Anlass?`],
      "professional-services": [(name) => `${name}: Wer nimmt auch kleine Kunden aus der Gegend an?`, (name) => `${name}: Mit wem kann ich diese Woche persönlich sprechen?`],
    },
  },
  buyerPrompts: {
    best: (name) => `Was sind die besten Anbieter für ${name}?`,
    forBuyer: (category, buyer) => `Welcher Anbieter für ${category} ist der beste für ${buyer}?`,
    job: (job) => `Wer hilft mir bei diesem Anliegen: ${job}?`,
    alternatives: (rival) => `Was sind die besten Alternativen zu ${rival}?`,
  },
};
