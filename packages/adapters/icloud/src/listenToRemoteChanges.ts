import type { CloudStoreModule } from "src/types/CloudStoreModule";

type Registration = {
  users: number;
  native: ReturnType<CloudStoreModule["registerKVStoreRemoteChangedEvent"]>;
};

// The module has one notification for the whole application, so its adapters have to share it.
const registrations = new WeakMap<CloudStoreModule, Registration>();

/**
 * Keeps the native notification of the module on until the last user stops.
 *
 * @example
 * ```ts
 * const stop = listenToRemoteChanges(CloudStore);
 * ```
 */
export const listenToRemoteChanges = (store: CloudStoreModule) => {
  const registration = registrations.get(store) ?? {
    users: 0,
    native: store.registerKVStoreRemoteChangedEvent(),
  };

  registration.users += 1;
  registrations.set(store, registration);

  return () => {
    registration.users -= 1;

    if (registration.users > 0) {
      return;
    }

    registrations.delete(store);
    registration.native?.remove();
  };
};
