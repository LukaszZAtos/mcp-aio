import type { CodeIntelligenceCopy } from './code-intelligence-en'

export const codeIntelligenceDe: CodeIntelligenceCopy = {
  eyebrow: 'Code-Intelligenz',
  title: 'Fragen Sie Ihren Agent, wo ein Symbol liegt und was eine Änderung berührt',
  sub: 'Zwei schreibgeschützte Werkzeuge verfolgen ein Symbol im Code und ranken Dateien, die von einem Symbol oder einer geänderten Datei abhängen. Die Beispiele unten sind ein echter Lauf auf diesem Repository.',
  realBadge: 'Echter Lauf · gekürzt',
  realNote: 'Aus einem echten stdio-MCP-Aufruf auf diesem Repository mit dem Profil full. `...` markiert ausgelassene Felder; die vollständige Antwort steht im Proof.',
  excerptLabel: 'Gekürzte Ausgabe',
  inputLabel: 'Eingabe',
  symbolAsk: 'Wo ist ein Symbol definiert, importiert und aufgerufen? Liefert Datei, Zeile und Art für jeden Treffer.',
  impactAsk: 'Welche Dateien hängen von einem Symbol oder einer geänderten Datei ab? Liefert eine Rangliste mit einem Grund pro Treffer.',
  symbolSummary: 'Definition in code-health.ts:417, Import in symbols.ts:10 und Aufruf in symbols.ts:643. Das Ergebnis ist teilweise.',
  impactSummary: 'symbols.ts steht an erster Stelle: Grund direct_import, Punktzahl 50, abhängiges Symbol registerSymbolTools. Das Ergebnis ist teilweise.',
  copyAria: (tool) => `Beispielausgabe ${tool} kopieren`,
  outputAria: (tool) => `Beispielausgabe ${tool}`,
  readOnlyTitle: 'Schreibgeschützt, ohne Einrichtung',
  readOnlyBody: 'Beide Werkzeuge lesen TypeScript-, JavaScript- und Python-Quelltext als Text. Sie sind schreibgeschützt, brauchen keine Einrichtung, liegen in der Gruppe files und kommen in den Standardprofilen orchestrator und full, die ein Agent bereits nutzt.',
  groupLabel: 'Gruppe',
  profilesLabel: 'Standardprofile',
  limitsTitle: 'Was die Ausgabe nicht beweist',
  limits: [
    'Ein Treffer ist ein Hinweis, kein Beweis: Lesen Sie die Datei, bevor Sie Code ändern.',
    'Dynamische Importe und aus Strings gebaute Pfade werden nicht gesehen.',
    'Das Ergebnis sagt, wenn es teilweise ist: partial: true und eine Warnung.',
  ],
  sourceLabel: 'Quelle',
}
