import { defineEvent } from "@atlas/sdk";

/** Kullanıcı pasife alındı: açık onaylar ve atamalar devredilmeli. */
export interface UserDeactivatedV1Payload {
  readonly userId: string;
}

export const UserDeactivatedV1 = defineEvent<UserDeactivatedV1Payload>(
  "base.user-deactivated.v1",
);

export function parseUserDeactivatedV1(
  payload: unknown,
): UserDeactivatedV1Payload {
  const v = payload as Partial<UserDeactivatedV1Payload> | null;
  if (typeof v?.userId !== "string" || v.userId === "")
    throw new Error("userId boş olmayan metin olmalı");
  return { userId: v.userId };
}
