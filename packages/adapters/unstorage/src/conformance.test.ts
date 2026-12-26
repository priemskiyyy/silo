import { testStorageAdapter } from "@priemskiyyy/silo/testing";
import { unstorage } from "src/unstorage";
import { createStorage } from "unstorage";
import memoryDriver from "unstorage/drivers/memory";

// The real library over its memory driver, so key normalization and value
// parsing are the ones every driver goes through.
testStorageAdapter({
  name: "unstorage",
  createAdapter: () =>
    unstorage({ storage: createStorage({ driver: memoryDriver() }) }),
});
