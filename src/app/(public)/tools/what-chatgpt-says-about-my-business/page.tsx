// What ChatGPT answers a buyer who asks about one business, shown as it was given. The answer has no address of its own.
import type React from "react";
import type { Metadata } from "next";
import { copy } from "@/lib/presentation/copy";
import { PUBLIC_ROUTE_SEO } from "../../_seo/routes";
import { staticMetadata } from "../../_seo/metadata";
import { ExampleTag } from "../../_how/visuals";
import { websiteWords } from "../../_landing/WebsiteField";
import { BAND } from "../../_library/parts";
import { EXAMPLE_SAID } from "../_check/example";
import { Explained } from "../_check/parts";
import { ToolClose } from "../_check/ToolClose";
import { Ticks } from "../_check/ToolForm";
import { ToolFrame } from "../_check/ToolPage";
import { toolOf } from "../_check/tools";
import { askChatGptAboutMe } from "./actions";
import { AnswerCard, Answered, Ask, AskForm, NextField } from "./ask-leaf";
import { exampleAsked, wordsOf } from "./words";

export const metadata: Metadata = staticMetadata(PUBLIC_ROUTE_SEO.chatgptSays);

// Rendered per request, so its scripts carry the nonce the middleware's policy names.
export const dynamic = "force-dynamic";

const NEXT = "tools.says.next";
const TOOL = toolOf("what-chatgpt-says-about-my-business");

export default async function WhatChatGptSaysPage(p: { searchParams: Promise<{ example?: string | string[] }> }): Promise<React.JSX.Element> {
  const form = (
    <AskForm
      words={{
        business: { label: copy("tools.says.business"), placeholder: copy("tools.says.business.placeholder") },
        town: { label: copy("tools.says.town"), placeholder: copy("tools.says.town.placeholder") },
        website: { label: copy("tools.says.website"), placeholder: copy(TOOL.field.placeholder) },
      }}
      submit={copy(TOOL.field.submit)}
      busy={copy("tools.says.busy")}
    >
      <Ticks words={TOOL.field.ticks} />
    </AskForm>
  );
  const result = (
    <div className={BAND}>
      <Answered free={copy("tools.site.free")}>
        <AnswerCard lines={wordsOf(EXAMPLE_SAID)} tag={<ExampleTag />} />
      </Answered>
    </div>
  );
  return (
    <Ask action={askChatGptAboutMe} initial={exampleAsked((await p.searchParams).example)}>
      <ToolFrame tool={TOOL} form={form} result={result}>
        {(["missing", "wrong", "others"] as const).map((each) => (
          <Explained key={each} name={`tools.says.${each}`}>
            <p>{copy(`tools.says.${each}.line`)}</p>
          </Explained>
        ))}
        <ToolClose line={NEXT} field={<NextField words={websiteWords()} tool={TOOL.tag} />} />
      </ToolFrame>
    </Ask>
  );
}
