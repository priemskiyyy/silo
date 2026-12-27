import { SILO_CONTEXT } from "src/context/SiloContext";
import type { RegisteredSilo } from "src/types/Register";
import { computed, defineComponent, provide, shallowRef, watch } from "vue";

/** Provider inputs. @example `const props = { silo, scope: "account" } satisfies SiloProviderProps;` */
export type SiloProviderProps = {
  silo: RegisteredSilo;
  scope?: string | undefined;
};

/**
 * Provides an application-owned Silo and a reactive scope to descendant composables.
 * @example `<SiloProvider :silo="silo" :scope="account"><Settings /></SiloProvider>`
 */
export const SiloProvider = defineComponent(
  (props: SiloProviderProps, { slots }) => {
    // Vue sets one prop after the other, and a composable follows at once. Read directly, a new
    // store would be asked for the old scope.
    const selected = shallowRef({ silo: props.silo, scope: props.scope });
    watch([() => props.silo, () => props.scope], ([silo, scope]) => {
      selected.value = { silo, scope };
    });
    provide(
      SILO_CONTEXT,
      computed(() => {
        const { silo, scope } = selected.value;

        return { silo, scope: scope === undefined ? silo : silo.scope(scope) };
      }),
    );
    return () => slots.default?.();
  },
  { name: "SiloProvider", props: ["silo", "scope"] },
);
