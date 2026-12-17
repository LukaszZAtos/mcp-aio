# Polish screen proof

Same screen (`overview`) captured in the running console, signed in with the UI token:

- `overview-pl-1440.png` — Polish (`<html lang="pl">`, `?lang=pl&view=overview`), 1440×950.
- `overview-uk-1440.png` — Ukrainian (`<html lang="uk">`, `?lang=uk&view=overview`), 1440×950 (see `../uk/`).

The overview shows the translated shell, navigation, status line and the
translated message bar (for example the missing AI provider warning). The
server error copy is translated by `localizeServerErrorPayload` through
`src/server/error-sources.json`.

axe-core 4.14.1 run in the same page with default rules: 0 violations in Polish
and 0 violations in Ukrainian.
