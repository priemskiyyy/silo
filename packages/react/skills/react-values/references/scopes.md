# Scopes and handles in React

## Scope a subtree, or pass handles

Use this when a subtree reads one user's values, or a component reads a value from a scope of its own.

```tsx
import { SiloProvider, useScope, useValue } from "@priemskiyyy/silo-react";
import { silo } from "src/silo";

const AccountTheme = () => {
  const [theme] = useValue("theme");
  const account = useScope();

  return (
    <button onClick={() => account.clear().catch(() => {})}>
      Reset {theme}
    </button>
  );
};

type AccountProps = { userId: string };

export const Account = ({ userId }: AccountProps) => (
  <SiloProvider silo={silo} scope={`users:${encodeURIComponent(userId)}`}>
    <AccountTheme />
  </SiloProvider>
);

type WorkspaceThemeProps = { workspaceId: string };

export const WorkspaceTheme = ({ workspaceId }: WorkspaceThemeProps) => {
  const [theme, setTheme] = useValue(
    silo.scope(`workspaces:${encodeURIComponent(workspaceId)}`).value("theme"),
  );

  return <button onClick={() => setTheme("dark")}>{theme}</button>;
};
```

- Key-based hooks read under the nearest provider's `scope`. Changing it re-points them without remounting.
- A handle passed to `useValue` or `useValueStatus` selects that exact value and ignores the provider's scope. It needs neither a provider nor `Register`, and changing the handle retargets the subscription.
- Hooks only unsubscribe. Releasing a scope is the application's job (scope-values).
- The reset handler drops the rejection of `clear()`, because a failed removal is already reported as a `write` error on each value's status.
