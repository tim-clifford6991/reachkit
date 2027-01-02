# Refunding the tester

**ReachKit refunds nothing by itself but a name it could not buy or renew** (`docs/SPEC.md` §3 *Refund or dispute ends access*):
the plan is month to month, and a cancel keeps access to the end of the paid period. These steps are
for a refund made by hand, such as one the law requires, the tester's own, or the 30-day money back
on a first payment (`docs/SPEC.md` §1 *30-day money back and founder places*). Only the owner can do
them, because each one is an act in a vendor dashboard. Do them after the walk has ended, including
step 7 (the stopped page), so the refund does not cut the walk short.

**A full refund of the last paid month ends access by itself.** Stripe's `charge.refunded` reaches ReachKit's webhook, which
cancels the subscription at once and sets `users.paid_through` to that moment (`docs/SPEC.md` §3,
`src/lib/account/billing/end-now.ts`). An opened dispute on any month does the same. A
partial refund changes nothing, and a full refund of an earlier month leaves access on while a later
month is paid. So for the 30-day money back with a second month already paid, refund **both** payments
by hand: that ends access. No step here needs SQL that writes.

## The steps

1. **Find the tester's customer** in the Stripe dashboard, in **live** mode: Customers → search their
   address → the first payment.
2. If the tester wants the published page off their site, do that first (below).
3. **Refund it**, the full amount, and a second month's payment too if there is one. Write down each
   refund id (`re_…`).
4. **Check it.** Within a few minutes the subscription reads *Canceled* in Stripe. In a private
   window, sign in as the tester would: `/app` must no longer serve the dashboard.
5. **If the subscription is still active**, read the webhook delivery in Stripe (Developers →
   Webhooks → the `charge.refunded` event) and press *Resend*.
6. **Reply with the export.** The guarantee is "Full refund. Keep a copy of every page we wrote." The owner's
   reply to the refund request points to Settings › *Export Everything*, which still downloads
   every page after access ends (`/api/export` has no access gate). The reply does not say a
   refund was made (`docs/SPEC.md` §3).

Do **not** delete the account instead. Deleting ends access too, but it also purges
the tester's data. That includes the published page and the findings the issues will point at. If
the tester asks for deletion, do it after the findings are filed.

## The published page

The refund does not take the tester's page down. If the tester wants it off their site, they do it
themselves by removing the DNS record. The owner can also do it with
Settings → Danger zone → *unpublish all*, signed in as the tester, before the refund. Record which one
was done.

## Where to record it

Record it as **one comment on #2916**, with these fields:

```
Refund — <date, UTC>
Stripe refund: re_… (live) · <amount> · <time>
Subscription: sub_… canceled by the webhook · <time>
Access check: /app refused in a private window · <time>
Published page: left live / unpublished by <who, how>
```

Also add it to the walk's timeline when #2916 is closed. Put no card detail and no address in the
comment. The Stripe ids are enough to find everything else.
