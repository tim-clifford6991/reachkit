

export function rawTextMessage(text: string, tokensIn = 100, tokensOut = 50) {
  return {
    content: [{ type: "text", text }],
    stop_reason: "end_turn",
    usage: { input_tokens: tokensIn, output_tokens: tokensOut },
  };
}

/** A response in which the model called the forced tool: `input` is the
 *  answer, already a value, exactly as the vendor returns it. `name` is the
 *  tool's name — the call site, with any character a tool name may not
 *  carry written as `_`. */
export function toolUseMessage(input: unknown, tokensIn = 100, tokensOut = 50, name = "answer") {
  return {
    content: [{ type: "tool_use", id: "toolu_fixture", name, input }],
    stop_reason: "tool_use",
    usage: { input_tokens: tokensIn, output_tokens: tokensOut },
  };
}

/** The whole input a call was asked with, put back together from its instructions and its quoted message. */
export function askedOf(request: { system?: string; messages: { content: string }[] }): string {
  const { locale, ...own } = JSON.parse(request.system?.split("\n\n")[2] ?? "{}") as Record<string, unknown>;
  return JSON.stringify({ ...own, ...(JSON.parse(request.messages[0]?.content ?? "{}") as object), ...(locale === undefined ? {} : { locale }) });
}

/** A whole brief of the business a profile describes, as the model answers it. No page bears out its buyer or job. */
export function briefAnswer(profile: { category: string; job: string; offeringType: string; audienceTerms: readonly string[]; namedRivals: readonly string[]; vocabulary: readonly string[]; brandTokens: readonly string[] }) {
  return {
    ...profile, name: null, categoryReason: "Its headline says so.", synonyms: [], kind: "software", reach: "national", servesCity: "", offerings: [],
    buyer: { text: profile.audienceTerms.join(" and "), quote: "" }, job: { text: profile.job, quote: "" },
    products: [], claims: [], differences: [], notOurMarket: [], watch: [], terms: [], needs: [], industry: [],
    voice: { text: "Plain and direct.", tone: "plain", person: "you", vocabulary: [] },
  };
}
