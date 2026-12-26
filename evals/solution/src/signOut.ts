import type { openStore } from "src/openStore";

export const signOut = async (
  store: ReturnType<typeof openStore>,
  name: string,
) => {
  const person = store.scope(`people:${name}`);

  await person.clear();
  await person.release();
};
