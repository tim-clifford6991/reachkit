// Follow-up 2 for a website no AI answer mentions: a state of the `nurture` kind, filed in `variants/`.
import { composeNurture } from "../../tests/mail/preview/kinds";

/** What `npm run mail:samples` writes: both bodies and the subject, as a send composes them. */
export const compose = () => composeNurture(2, { page: null, rival: { domain: "rival.example", links: 5, mentions: 0, of: 9 }, missing: [] });

export default async function NurtureFollowUp2UnmentionedMail() {
  return (await compose()).document;
}
