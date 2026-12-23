import type { CodeIntelligenceCopy } from './code-intelligence-en'

export const codeIntelligenceFr: CodeIntelligenceCopy = {
  eyebrow: 'Intelligence du code',
  title: 'Demandez à votre agent où vit un symbole et ce qu’un changement touche',
  sub: 'Deux outils en lecture seule suivent un symbole dans le code et classent les fichiers qui dépendent d’un symbole ou d’un fichier modifié. Les exemples ci-dessous sont une exécution réelle sur ce dépôt.',
  realBadge: 'Exécution réelle · raccourcie',
  realNote: 'Capturée depuis un appel stdio MCP réel sur ce dépôt avec le profil full. `...` marque les champs omis ; la réponse complète est dans la preuve.',
  excerptLabel: 'Sortie raccourcie',
  inputLabel: 'Entrée',
  symbolAsk: 'Où un symbole est-il défini, importé et appelé ? Renvoie le fichier, la ligne et le type de chaque résultat.',
  impactAsk: 'Quels fichiers dépendent d’un symbole ou d’un fichier modifié ? Renvoie un classement avec une raison par résultat.',
  symbolSummary: 'Définition dans code-health.ts:417, import dans symbols.ts:10 et appel dans symbols.ts:640. Le résultat est partiel.',
  impactSummary: 'symbols.ts arrive en premier : raison direct_import, score 50, symbole dépendant registerSymbolTools. Le résultat est partiel.',
  copyAria: (tool) => `Copier la sortie d’exemple de ${tool}`,
  outputAria: (tool) => `Sortie d’exemple de ${tool}`,
  readOnlyTitle: 'Lecture seule, sans configuration',
  readOnlyBody: 'Les deux outils lisent le code TypeScript, JavaScript et Python comme du texte. Ils sont en lecture seule, ne demandent aucune configuration, appartiennent au groupe files et sont dans les profils standard orchestrator et full qu’un agent utilise déjà.',
  groupLabel: 'Groupe',
  profilesLabel: 'Profils standard',
  limitsTitle: 'Ce que la sortie ne prouve pas',
  limits: [
    'Un résultat est un indice, pas une preuve : lisez le fichier avant de modifier le code.',
    'Les imports dynamiques et les chemins construits à partir de chaînes ne sont pas vus.',
    'Le résultat dit quand il est partiel avec partial: true et un avertissement.',
  ],
  sourceLabel: 'Source',
}
