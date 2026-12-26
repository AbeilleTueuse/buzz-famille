export interface PronunciationRule {
  pattern: RegExp;
  replacement: string;
  description: string;
}

/**
 * Règles phonétiques françaises appliquées uniquement au texte envoyé à Gemini TTS (`textTts`).
 * Ne jamais les appliquer à `textScreen`.
 */
export const FRENCH_TTS_PRONUNCIATION_RULES: readonly PronunciationRule[] = [
  {
    pattern: /(?<![\p{L}])cerfs?(?![\p{L}])/giu,
    replacement: 'cère',
    description: 'f final muet (cerf / cerfs / cerf-volant → cère)',
  },
  {
    pattern: /(?<![\p{L}])nerfs?(?![\p{L}])/giu,
    replacement: 'nère',
    description: 'f final muet (nerf / nerfs → nère)',
  },
  {
    pattern: /(?<![\p{L}])faons?(?![\p{L}])/giu,
    replacement: 'fan',
    description: 'aon prononcé /ɑ̃/ (faon / faons → fan)',
  },
  {
    pattern: /(?<![\p{L}])taons?(?![\p{L}])/giu,
    replacement: 'ton',
    description: 'aon prononcé /ɔ̃/ (taon / taons → ton)',
  },
  {
    pattern: /(?<![\p{L}])paons?(?![\p{L}])/giu,
    replacement: 'pan',
    description: 'aon prononcé /ɑ̃/ (paon / paons → pan)',
  },
  {
    pattern:
      /(?<![\p{L}])((?:les|des|aux|ces|mes|tes|ses|nos|vos|leurs)\s+|d['’])œufs(?![\p{L}])/giu,
    replacement: '$1eu',
    description: 'œufs au pluriel : f et s muets (sans toucher au singulier œuf)',
  },
  {
    pattern:
      /(?<![\p{L}])((?:les|des|aux|ces|mes|tes|ses|nos|vos|leurs|de)\s+|d['’])bœufs(?![\p{L}])/giu,
    replacement: '$1beu',
    description: 'bœufs au pluriel : f et s muets (sans toucher au singulier bœuf)',
  },
  {
    pattern: /(?<![\p{L}])Metz(?![\p{L}])/gu,
    replacement: 'Messe',
    description: 'Nom propre Metz (tz → sse)',
  },
  {
    pattern: /(?<![\p{L}])Auxerre(?![\p{L}])/gu,
    replacement: 'Aussère',
    description: 'Nom propre Auxerre (x → ss)',
  },
  {
    pattern: /(?<![\p{L}])Chamonix(?![\p{L}])/gu,
    replacement: 'Chamoni',
    description: 'Nom propre Chamonix (x final muet)',
  },
];

function preserveInitialCase(original: string, replacement: string): string {
  const firstOrig = original[0];
  const firstRepl = replacement[0];
  if (!firstOrig || !firstRepl) {
    return replacement;
  }
  const isUpper = firstOrig === firstOrig.toUpperCase() && firstOrig !== firstOrig.toLowerCase();
  if (isUpper) {
    return firstRepl.toUpperCase() + replacement.slice(1);
  }
  return replacement;
}

/**
 * Normalise un texte français avant envoi à la synthèse vocale Gemini TTS afin d'éviter
 * les erreurs de prononciation sur les consonnes muettes et noms propres pièges.
 */
export function normalizeFrenchTtsPronunciation(text: string): string {
  let result = text;
  for (const rule of FRENCH_TTS_PRONUNCIATION_RULES) {
    result = result.replace(rule.pattern, (match, ...args: unknown[]) => {
      if (rule.replacement.includes('$1')) {
        const group1 = typeof args[0] === 'string' ? args[0] : '';
        return rule.replacement.replace('$1', group1);
      }
      return preserveInitialCase(match, rule.replacement);
    });
  }
  return result;
}
