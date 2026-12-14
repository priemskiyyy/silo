// Names a page may use without declaring them. They stand for the reader's
// own application: its store, the identities it scopes by, and the session,
// helpers and components around it.
import type { ReactNode } from "react";
import type {
  JournalSchema,
  Schema as ApplicationSchema,
  silo as application,
  storages as applicationStorages,
} from "./silo";

declare global {
  const silo: typeof application;
  const storages: typeof applicationStorages;
  const Schema: typeof ApplicationSchema;
  const entries: typeof JournalSchema;

  const userId: string;
  const previousUserId: string;
  const workspaceId: string;
  const documentId: string;
  const notebookId: string;
  const text: string;
  const props: { workspaceId: string };

  const consent: { granted: boolean };
  const session: { token: string };
  const ablyClient: AblyRealtime;
  const userOf: (request: Request) => string;
  const render: (value: unknown) => string;
  const report: (...details: unknown[]) => void;

  const App: () => ReactNode;
  const Dashboard: () => ReactNode;
  const Preferences: () => ReactNode;
  const Entries: () => ReactNode;

  namespace NodeJS {
    // eslint-disable-next-line @typescript-eslint/consistent-type-definitions -- declaration merging needs an interface.
    interface ProcessEnv {
      REDIS_URL: string;
    }
  }
}
