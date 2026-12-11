// SPEC §3 — the sign-in screen at a fixed arrival (a checkout return, a dead or an unspent link): prerendered, its line in the first paint.
import type React from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { SIGNIN_ARRIVALS, type SignInArrival } from "@/lib/account/identity/addresses";
import { PUBLIC_ROUTE_SEO } from "../../_seo/routes";
import { staticMetadata } from "../../_seo/metadata";
import { SignInForm } from "../form";
import { signInWords } from "../words";

export const metadata: Metadata = staticMetadata(PUBLIC_ROUTE_SEO.signin);

export function generateStaticParams(): { arrival: SignInArrival }[] {
  return SIGNIN_ARRIVALS.map((arrival) => ({ arrival }));
}

export default async function SignInArrivalPage(props: { params: Promise<{ arrival: SignInArrival }> }): Promise<React.JSX.Element> {
  const { arrival } = await props.params;
  // Every arrival is built; any other address is a 404.
  if (!SIGNIN_ARRIVALS.includes(arrival)) notFound();
  return <SignInForm arrival={arrival} words={signInWords()} />;
}
