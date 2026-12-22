// Sign-in links minted through the real `issueLink`, for a suite about the occasion they are sent on.
import { setIdentityAuth } from "../../../src/lib/account/identity/auth";
import { setIdentityStore } from "../../../src/lib/account/identity/store";
import { fakeIdentityAuth, newFakeAuth } from "./fake-auth";
import { memoryIdentityStore, newMemoryIdentity } from "./memory-store";

/** Every link asked for belongs to the account `userIdOf` names for the address; `null` is a vendor that mints none. */
export function issuingLinks(userIdOf: (email: string) => string | null, asked: (email: string) => void = () => undefined): void {
  setIdentityStore({ ...memoryIdentityStore(newMemoryIdentity()), signInLink: async () => ({ ok: true, link: null }) });
  setIdentityAuth({
    ...fakeIdentityAuth(newFakeAuth()),
    async generateLink(a) {
      asked(a.email);
      const userId = userIdOf(a.email);
      return userId === null ? { ok: false } : { ok: true, userId, tokenHash: "tok", type: "magiclink" };
    },
  });
}

export function resetLinks(): void {
  setIdentityStore(null);
  setIdentityAuth(null);
}
