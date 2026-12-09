// SPEC §3 — the sign-in route and its `<head>`, prerendered; a fixed arrival has its own page under `[arrival]`.
//
// **`noindex`, from the table** (`_seo/routes.ts`): a sign-in form has
// nothing to rank and is the one public screen whose job is to hand out a
// credential by mail. It stays reachable and linked from every public
// header, and is left out of the index on purpose.
import type React from "react";
import type { Metadata } from "next";
import { PUBLIC_ROUTE_SEO } from "../_seo/routes";
import { staticMetadata } from "../_seo/metadata";
import { SignInForm } from "./form";
import { signInWords } from "./words";

export const metadata: Metadata = staticMetadata(PUBLIC_ROUTE_SEO.signin);

export default function SignInPage(): React.JSX.Element {
  return <SignInForm words={signInWords()} />;
}
