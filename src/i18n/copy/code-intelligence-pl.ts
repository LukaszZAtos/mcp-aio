import type { CodeIntelligenceCopy } from './code-intelligence-en'

export const codeIntelligencePl: CodeIntelligenceCopy = {
  eyebrow: 'Inteligencja kodu',
  title: 'Zapytaj agenta, gdzie \u017cyje symbol i czego dotknie zmiana',
  sub: 'Dwa narz\u0119dzia tylko do czytania \u015bledz\u0105 symbol w kodzie i szereguj\u0105 pliki zale\u017cne od symbolu lub zmienionego pliku. Przyk\u0142ady poni\u017cej to prawdziwe uruchomienie na tym repozytorium.',
  realBadge: 'Prawdziwe uruchomienie \u00b7 skr\u00f3cone',
  realNote: 'Zapisane z prawdziwego wywo\u0142ania stdio MCP na tym repozytorium z profilem full. `...` oznacza pomini\u0119te pola; pe\u0142na odpowied\u017a jest w dowodzie.',
  excerptLabel: 'Skr\u00f3cona odpowied\u017a',
  inputLabel: 'Wej\u015bcie',
  symbolAsk: 'Gdzie symbol jest zdefiniowany, zaimportowany i wywo\u0142any? Zwraca plik, lini\u0119 i rodzaj ka\u017cdego trafienia.',
  impactAsk: 'Kt\u00f3re pliki zale\u017c\u0105 od symbolu lub zmienionego pliku? Zwraca ranking z powodem dla ka\u017cdego trafienia.',
  symbolSummary: 'Definicja w code-health.ts:417, import w symbols.ts:10 i wywo\u0142anie w symbols.ts:643. Wynik jest cz\u0119\u015bciowy.',
  impactSummary: 'symbols.ts jest pierwszy: pow\u00f3d direct_import, punktacja 50, zale\u017cny symbol registerSymbolTools. Wynik jest cz\u0119\u015bciowy.',
  copyAria: (tool) => `Kopiuj przyk\u0142adow\u0105 odpowied\u017a ${tool}`,
  outputAria: (tool) => `Przyk\u0142adowa odpowied\u017a ${tool}`,
  readOnlyTitle: 'Tylko do czytania, bez konfiguracji',
  readOnlyBody: 'Oba narz\u0119dzia czytaj\u0105 \u017ar\u00f3d\u0142a TypeScript, JavaScript i Python jako tekst. S\u0105 tylko do czytania, nie wymagaj\u0105 konfiguracji, nale\u017c\u0105 do grupy files i s\u0105 w standardowych profilach orchestrator i full, kt\u00f3rych agent ju\u017c u\u017cywa.',
  groupLabel: 'Grupa',
  profilesLabel: 'Standardowe profile',
  limitsTitle: 'Czego odpowied\u017a nie dowodzi',
  limits: [
    'Trafienie to podpowied\u017a, nie dow\u00f3d: przeczytaj plik, zanim zmienisz kod.',
    'Dynamiczne importy i \u015bcie\u017cki budowane ze string\u00f3w nie s\u0105 widoczne.',
    'Wynik m\u00f3wi, kiedy jest cz\u0119\u015bciowy: partial: true i ostrze\u017cenie.',
  ],
  sourceLabel: '\u0179r\u00f3d\u0142o',
}
