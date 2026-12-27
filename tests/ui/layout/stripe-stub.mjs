// Stripe's test mode as the sweep's second app reads it: the right price and coupon, and a checkout as its id names it.
import { EventEmitter } from "node:events";
import https from "node:https";
import { syncBuiltinESMExports } from "node:module";
import { Readable } from "node:stream";

const ANSWERS = {
  prices: { currency: "eur", unit_amount: 7900, recurring: { interval: "month" }, tax_behavior: "inclusive", active: true },
  coupons: { currency: "eur", amount_off: 3000, duration: "forever", valid: true },
};

const checkout = (id) => (id.startsWith("cs_test_paid") ? { status: "complete" } : { status: "open", url: "https://checkout.stripe.com/c/pay/sweep" });

const real = https.request;
https.request = (options, ...rest) => {
  if (options.host !== "api.stripe.com") return real(options, ...rest);
  const [, , kind, , id] = options.path.split("/");
  const body = Readable.from([JSON.stringify(kind === "checkout" ? checkout(id) : ANSWERS[kind])], { objectMode: false });
  const end = () => request.emit("response", Object.assign(body, { statusCode: 200, headers: {}, complete: true }));
  const request = Object.assign(new EventEmitter(), { setTimeout() {}, write() {}, destroy() {}, end });
  setImmediate(() => request.emit("socket", { connecting: false }));
  return request;
};
syncBuiltinESMExports();
