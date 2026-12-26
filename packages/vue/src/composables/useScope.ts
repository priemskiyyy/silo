import { useSiloContext } from "src/composables/internal/useSiloContext";
import { computed } from "vue";

/** Follows the provider's scope. @example `await useScope().value.clear();` */
export const useScope = () => {
  const context = useSiloContext();
  return computed(() => context.value.scope);
};
