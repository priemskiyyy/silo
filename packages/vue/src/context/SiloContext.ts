import type { RegisteredScope, RegisteredSilo } from "src/types/Register";
import type { ComputedRef, InjectionKey } from "vue";

export const SILO_CONTEXT: InjectionKey<
  ComputedRef<{
    silo: RegisteredSilo;
    scope: RegisteredScope;
  }>
> = Symbol("silo");
