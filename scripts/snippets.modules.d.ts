// Stand-ins for packages a reader installs that this workspace does not, and
// for the globals their platforms provide. A script file, not a module, so each
// block declares a module instead of augmenting one. Keep them to what the
// documentation uses.

declare module "superjson" {
  const superjson: {
    stringify: (value: unknown) => string;
    parse: <T = unknown>(text: string) => T;
  };

  export default superjson;
}

declare module "valibot" {
  import type { StandardSchema } from "@priemskiyyy/silo";

  export const string: () => StandardSchema<string>;
  export const object: <
    TEntries extends Record<string, StandardSchema<unknown>>,
  >(
    entries: TEntries,
  ) => StandardSchema<{
    [TKey in keyof TEntries]: TEntries[TKey] extends StandardSchema<infer T>
      ? T
      : never;
  }>;
}

declare module "arktype" {
  import type { StandardSchema } from "@priemskiyyy/silo";

  export const type: <TDefinition extends Record<string, "string">>(
    definition: TDefinition,
  ) => StandardSchema<{ [TKey in keyof TDefinition]: string }>;
}

declare module "react-native-mmkv" {
  export const createMMKV: (configuration?: {
    id?: string;
    path?: string;
    encryptionKey?: string;
  }) => {
    getString(key: string): string | undefined;
    set(key: string, value: boolean | string | number | ArrayBuffer): void;
    remove(key: string): boolean;
    getAllKeys(): string[];
    addOnValueChangedListener(listener: (key: string) => void): {
      remove: () => void;
    };
  };
}

declare module "react-native-keychain" {
  type Options = {
    service?: string;
    accessible?: string;
    accessControl?: string;
  };

  export const setGenericPassword: (
    username: string,
    password: string,
    options?: Options,
  ) => Promise<false | { service: string; storage: string }>;
  export const getGenericPassword: (options?: Options) => Promise<
    | false
    | {
        username: string;
        password: string;
        service: string;
        storage: string;
      }
  >;
  export const resetGenericPassword: (options?: Options) => Promise<boolean>;
  export const getAllGenericPasswordServices: () => Promise<string[]>;
}

declare module "react-native-cloud-store" {
  export const kvGetItem: (key: string) => Promise<string | undefined>;
  export const kvSetItem: (key: string, value: string) => Promise<void>;
  export const kvRemoveItem: (key: string) => Promise<void>;
  export const kvGetAllItems: () => Promise<Record<string, string>>;
  export const registerKVStoreRemoteChangedEvent: () =>
    { remove: () => void } | undefined;
  export const onKVStoreRemoteChanged: (
    listener: (data: { reason: number; changedKeys?: string[] }) => void,
  ) => { remove: () => void };
}

declare module "@capacitor/preferences" {
  export const Preferences: {
    configure: (options: { group?: string }) => Promise<void>;
    get: (options: { key: string }) => Promise<{ value: string | null }>;
    set: (options: { key: string; value: string }) => Promise<void>;
    remove: (options: { key: string }) => Promise<void>;
    keys: () => Promise<{ keys: string[] }>;
  };
}

declare module "electron-store" {
  export default class Store {
    constructor(options?: { name?: string; watch?: boolean });
    store: Record<string, unknown>;
    get(key: string): unknown;
    set(key: string, value: unknown): void;
    delete(key: string): void;
    has(key: string): boolean;
    onDidAnyChange(
      callback: (
        newValue?: Record<string, unknown>,
        oldValue?: Record<string, unknown>,
      ) => void,
    ): () => void;
  }
}

declare module "@tauri-apps/plugin-store" {
  export class Store {
    static load(path: string): Promise<Store>;
    get<T>(key: string): Promise<T | undefined>;
    set(key: string, value: unknown): Promise<void>;
    delete(key: string): Promise<boolean>;
    keys(): Promise<string[]>;
    onChange<T>(
      callback: (key: string, value: T | undefined) => void,
    ): Promise<() => void>;
  }
}

declare module "cloudflare:workers" {
  export abstract class DurableObject<TEnv = unknown> {
    protected ctx: {
      storage: {
        get(key: string): Promise<unknown>;
        put(key: string, value: unknown): Promise<void>;
        delete(key: string): Promise<boolean>;
        list(): Promise<Map<string, unknown>>;
      };
    };
    protected env: TEnv;
  }
}

declare module "@priemskiyyy/simulcast-ably" {
  import type { RealtimeAdapter } from "@priemskiyyy/simulcast";

  export const ably: (options: { client: AblyRealtime }) => RealtimeAdapter;
}

type AblyRealtime = {
  connection: { state: string };
  close: () => void;
};

type KVNamespace = {
  get(key: string, type: "text"): Promise<string | null>;
  put(key: string, value: string): Promise<void>;
  delete(key: string): Promise<void>;
  list(options?: { cursor?: string }): Promise<{
    keys: { name: string }[];
    list_complete: boolean;
    cursor?: string;
  }>;
};

type ChromeStorageArea = {
  get: (keys: string | string[] | null) => Promise<Record<string, unknown>>;
  set: (items: Record<string, unknown>) => Promise<void>;
  remove: (keys: string | string[]) => Promise<void>;
  onChanged: {
    addListener: (
      listener: (
        changes: Record<string, { oldValue?: unknown; newValue?: unknown }>,
      ) => void,
    ) => void;
    removeListener: (
      listener: (
        changes: Record<string, { oldValue?: unknown; newValue?: unknown }>,
      ) => void,
    ) => void;
  };
};

declare const chrome: {
  storage: {
    local: ChromeStorageArea;
    sync: ChromeStorageArea;
    session: ChromeStorageArea;
  };
};

// The reader's own modules a page imports without showing them.

declare module "src/mmkv" {
  export { mmkv } from "@priemskiyyy/silo-mmkv";
}

declare module "src/mmkv.fixture" {
  import type { MmkvStorage } from "@priemskiyyy/silo-mmkv";

  export const createFakeMmkv: () => {
    storage: Extract<MmkvStorage, { delete: unknown }>;
  };
}

declare module "src/nativeKeyValue.fixture" {
  import type { MmkvStorage } from "@priemskiyyy/silo-mmkv";

  export const createFakeNativeStore: () => Extract<
    MmkvStorage,
    { delete: unknown }
  >;
}
