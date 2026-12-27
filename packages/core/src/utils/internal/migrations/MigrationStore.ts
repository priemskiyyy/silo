import type { AsyncMigrationStore } from "src/types/AsyncMigrationStore";
import type { SyncMigrationStore } from "src/types/SyncMigrationStore";
import { assertUnreachable } from "src/utils/common/assertUnreachable";
import { DEFAULT_STORAGE } from "src/utils/constants/keyspace";
import type { AcquiredStorages } from "src/utils/internal/adapter/AcquiredStorages";
import type { Keyspace, createKeyspaces } from "src/utils/internal/Keyspace";

/** Owns raw namespace access; typed views preserve each migration mode's return types. */
export class MigrationStore {
  #options;

  constructor(options: {
    backends: AcquiredStorages["backends"];
    keyspaces: ReturnType<typeof createKeyspaces>;
    assertActive: () => void;
  }) {
    this.#options = options;
  }

  synchronous = (name = DEFAULT_STORAGE): SyncMigrationStore => {
    const { adapter, keyspace } = this.#synchronousStorage(name);
    const store: SyncMigrationStore = {
      get: (key) => adapter.get(this.#physical(keyspace, key)),
      set: (key, raw) => {
        // undefined means absent, and no adapter is asked to store it.
        if (raw === undefined) {
          return store.remove(key);
        }

        return adapter.set(this.#physical(keyspace, key), raw);
      },
      remove: (key) => adapter.remove(this.#physical(keyspace, key)),
      keys: () => {
        this.#options.assertActive();
        if (typeof adapter.keys !== "function") {
          throw new Error(
            `The ${adapter.name} storage adapter cannot list its keys, so a migration cannot enumerate this namespace.`,
          );
        }
        return this.#relative(keyspace, adapter.keys());
      },
      storage: this.synchronous,
      copy: (key, { to = name, as = key } = {}) => {
        const raw = adapter.get(this.#physical(keyspace, key));
        if (raw === undefined) {
          return;
        }
        const target = this.#synchronousStorage(to);
        target.adapter.set(this.#physical(target.keyspace, as), raw);
      },
      move: (key, target = {}) => {
        const place = this.#compare(name, key, target);
        const raw = place === "PERHAPS_SAME" ? store.get(key) : undefined;
        store.copy(key, target);
        if (place === "SAME") {
          return;
        }
        adapter.remove(this.#physical(keyspace, key));
        if (raw === undefined) {
          return;
        }

        const { to = name, as = key } = target;
        const moved = store.storage(to);
        if (moved.get(as) === undefined) {
          moved.set(as, raw);
        }
      },
      rename: (from, to) => store.move(from, { as: to }),
    };
    return store;
  };

  asynchronous = (name = DEFAULT_STORAGE): AsyncMigrationStore => {
    const { adapter, keyspace } = this.#storage(name);
    const store: AsyncMigrationStore = {
      get: async (key) => adapter.get(this.#physical(keyspace, key)),
      set: async (key, raw) => {
        if (raw === undefined) {
          await store.remove(key);
          return;
        }

        await adapter.set(this.#physical(keyspace, key), raw);
      },
      remove: async (key) => {
        await adapter.remove(this.#physical(keyspace, key));
      },
      keys: async () => {
        this.#options.assertActive();
        if (typeof adapter.keys !== "function") {
          throw new Error(
            `The ${adapter.name} storage adapter cannot list its keys, so a migration cannot enumerate this namespace.`,
          );
        }
        return this.#relative(keyspace, await adapter.keys());
      },
      storage: this.asynchronous,
      copy: async (key, { to = name, as = key } = {}) => {
        const raw = await adapter.get(this.#physical(keyspace, key));
        if (raw === undefined) {
          return;
        }
        const target = this.#storage(to);
        await target.adapter.set(this.#physical(target.keyspace, as), raw);
      },
      move: async (key, target = {}) => {
        const place = this.#compare(name, key, target);
        const raw = place === "PERHAPS_SAME" ? await store.get(key) : undefined;
        await store.copy(key, target);
        if (place === "SAME") {
          return;
        }
        await adapter.remove(this.#physical(keyspace, key));
        if (raw === undefined) {
          return;
        }

        const { to = name, as = key } = target;
        const moved = store.storage(to);
        if ((await moved.get(as)) === undefined) {
          await moved.set(as, raw);
        }
      },
      rename: (from, to) => store.move(from, { as: to }),
    };
    return store;
  };

  #physical(keyspace: Keyspace, key: string) {
    this.#options.assertActive();
    return keyspace.physical([], key);
  }

  #relative(keyspace: Keyspace, keys: string[]) {
    return keys.flatMap((key) => {
      const stripped = keyspace.relative(key);
      if (stripped === null) {
        return [];
      }
      return [stripped];
    });
  }

  #storage(name: string) {
    this.#options.assertActive();
    const { backends, keyspaces } = this.#options;
    const adapter = backends[name]?.adapter;
    const keyspace = keyspaces[name];
    if (adapter === undefined || keyspace === undefined) {
      throw new Error(
        `Silo has no storage named "${name}"; declared: ${Object.keys(backends).join(", ")}.`,
      );
    }
    return { adapter, keyspace };
  }

  #synchronousStorage(name: string) {
    const { adapter, keyspace } = this.#storage(name);
    if (adapter.mode === "sync") {
      return { adapter, keyspace };
    }
    if (adapter.mode === "async") {
      throw new Error(
        "Synchronous migration access requires synchronous storages.",
      );
    }
    return assertUnreachable(adapter);
  }

  /**
   * One adapter with one physical key is one place. Two adapters of a kind, or over one native
   * handle, can lead to one place too, as when a candidate list falls back to the storage that is
   * moved from. Only the storage knows, so a move looks after the removal whether its copy is still
   * there. No other storage is asked, because a read can ask the user for a fingerprint.
   */
  #compare(
    name: string,
    key: string,
    {
      to = name,
      as = key,
    }: NonNullable<Parameters<SyncMigrationStore["move"]>[1]>,
  ) {
    const source = this.#storage(name);
    const target = this.#storage(to);
    if (
      this.#physical(source.keyspace, key) !==
      this.#physical(target.keyspace, as)
    ) {
      return "OTHER";
    }

    if (source.adapter === target.adapter) {
      return "SAME";
    }

    return source.adapter.name === target.adapter.name ||
      source.adapter.native === target.adapter.native
      ? "PERHAPS_SAME"
      : "OTHER";
  }
}
