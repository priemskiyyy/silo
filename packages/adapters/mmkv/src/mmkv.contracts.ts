// Typechecked, never imported: the instance of each supported MMKV must fit
// `mmkv()` with no cast, and stay itself as `native`, or the structural type
// has drifted from the library it names.
import { createMMKV } from "react-native-mmkv";
import { MMKV } from "react-native-mmkv-3";
import { mmkv } from "src/mmkv";

const third = mmkv({ storage: new MMKV({ id: "app" }) });
const fourth = mmkv({ storage: createMMKV({ id: "app" }) });

third.native.delete("theme");
export const removed: boolean = fourth.native.remove("theme");

// @ts-expect-error -- MMKV 4 has no `delete`.
fourth.native.delete("theme");

const { getString, set, getAllKeys, addOnValueChangedListener } = createMMKV();

mmkv({
  // @ts-expect-error -- an instance that can remove nothing.
  storage: { getString, set, getAllKeys, addOnValueChangedListener },
});
