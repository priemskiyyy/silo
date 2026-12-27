export type Who = "left" | "right";

export type Place = { scope: string; key: "word" | "draft" | "secure.token" };

export type Act =
  | { op: "set" | "remove" | "reload"; who: Who; place: Place }
  | { op: "clear" | "release"; who: Who; scope: string }
  | { op: "flush"; who: Who }
  /** The tab is closed, and opened again over the same storage. */
  | { op: "renew"; who: Who }
  /** The storage does what it was asked, and its answer is still on the way. */
  | { op: "reach"; at: number }
  | { op: "answer" | "fail"; at: number }
  | { op: "answer all" }
  | { op: "wait"; milliseconds: number };

export type Seat = {
  shown: string;
  heard: string;
  stored: string;
  status: string;
};
