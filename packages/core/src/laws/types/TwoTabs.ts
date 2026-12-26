export type Who = "left" | "right";

export type Place = { scope: string; key: "word" | "draft" | "secure.token" };

export type Act =
  | { op: "set" | "remove" | "reload"; who: Who; place: Place }
  | { op: "clear" | "release"; who: Who; scope: string }
  | { op: "flush"; who: Who }
  /** The tab is closed, and opened again over the same storage. */
  | { op: "renew"; who: Who }
  | { op: "answer" | "fail"; at: number }
  | { op: "answer all" }
  | { op: "wait"; milliseconds: number };

export type Seat = {
  shown: string;
  heard: string;
  stored: string;
  status: string;
  /** Somebody else's change came while a write of this tab was open. The documentation says that it is dropped. */
  isDropped: boolean;
};
