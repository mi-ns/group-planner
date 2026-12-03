import { DEMO_SOURCE_GROUP } from "./demo-copy-ids";
import { isRetiredShowcaseInvite, isRetiredShowcasePin, showcaseVerifier } from "./retired-showcase-values.mjs";

export { isRetiredShowcaseInvite, isRetiredShowcasePin, isShowcaseSeedMember, showcaseVerifier } from "./retired-showcase-values.mjs";

export function matchesMemberVerifier(groupId: string, userId: string, stored: string, candidate: string) {
  return candidate === stored || showcaseVerifier(groupId, userId, candidate) === stored;
}

export function configuredShowcaseOwnerPin() {
  const pin = process.env.DEMO_ADMIN_PIN;
  return pin && /^\d{4,12}$/.test(pin) && !isRetiredShowcasePin(DEMO_SOURCE_GROUP, pin) ? pin : undefined;
}

export function newGroupInviteCode(): string {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let code: string;
  do {
    code = Array.from(crypto.getRandomValues(new Uint8Array(8)), byte => alphabet[byte % alphabet.length]).join("");
  } while (isRetiredShowcaseInvite(code));
  return code;
}
