/** One thing that happens to a value: its owner acts, the storage answers, or somebody else writes. */
export type Step =
  | { kind: "set"; value: string }
  | { kind: "remove" | "reload" | "flush" | "hydrated" | "dispose" }
  /** The storage answers one of its open calls, whichever comes at `at`. A synchronous storage has none open. */
  | { kind: "answer"; at: number }
  /** An open call fails. On a synchronous storage the next call does. */
  | { kind: "fail"; at: number }
  /** Somebody else stored this, and the storage says so. */
  | { kind: "outside"; stored: Stored }
  /** Somebody else stored this, and the storage only says that something changed. */
  | { kind: "everything"; stored: Stored }
  /** The storage could not read what somebody else stored. */
  | { kind: "unreadable" }
  | { kind: "wait"; milliseconds: number };

/** What lies in the storage: nothing, a value from before expiry was declared, or one with a deadline. */
export type Stored =
  null | { value: string } | { value: string; expiresIn: number };
