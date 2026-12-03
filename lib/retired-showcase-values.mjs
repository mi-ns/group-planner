import { createHash } from "node:crypto";

const sourceGroup = "course-demo-20261006";
const seedMemberIds = new Set(Array.from({ length: 5 }, (_, index) => `${sourceGroup}-member-${index}`));

// Denylisted fingerprints of formerly public credentials. They never grant access.
const oldInviteDigest = "2263959dfd59494c1d4dd759f8adbf0e34dd36faeef885d86d9df97b4be07529";
const oldPinDigest = "158a323a7ba44870f23d96f1516dd70aa48e9a72db4ebb026b0a89e212a208ab";

function digest(value) {
  return createHash("sha256").update(value).digest("hex");
}

export function isRetiredShowcaseInvite(code) {
  return digest(code) === oldInviteDigest;
}

export function isRetiredShowcasePin(groupId, pin) {
  return groupId === sourceGroup && digest(pin) === oldPinDigest;
}

export function isShowcaseSeedMember(groupId, userId) {
  return groupId === sourceGroup && seedMemberIds.has(userId);
}

// Historic deployments recognize only the unprefixed 64-hex PBKDF2 format.
export function showcaseVerifier(groupId, userId, hash) {
  return isShowcaseSeedMember(groupId, userId) ? `showcase-v1:${hash}` : hash;
}
