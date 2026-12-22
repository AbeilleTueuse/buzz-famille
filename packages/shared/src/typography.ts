const NBSP = '\u00A0';

const URL_SPLIT_PATTERN = /(https?:\/\/\S+)/gi;

function formatNonUrlSegment(segment: string): string {
  return (
    segment
      // Espace insécable après «
      .replace(/«[ \t]+/g, `«${NBSP}`)
      // Espace insécable avant », ?, !, :, ;, %, €
      .replace(/[ \t]+([»?!:;%€])/g, `${NBSP}$1`)
      // Groupes de milliers (ex. 2 400, 1 250 000)
      .replace(/(\d)[ \t]+(?=\d{3}(?:[^\d]|$))/g, `$1${NBSP}`)
      // Nombre suivi d'une unité courante
      .replace(
        /(\d)[ \t]+(km\/h|km|cm|kg|pts|min|°C|[mghs])(?=$|[\s.,;:!?»)\]])/gi,
        `$1${NBSP}$2`,
      )
      // Titres royaux/papes/préfixes suivis d'un chiffre romain ou nombre
      .replace(
        /\b(Louis|Henri|Charles|Napoléon|François|chapitre|tome|acte)[ \t]+([IVXLCDM]+(?:er|re|e)?|\d+)\b/gi,
        `$1${NBSP}$2`,
      )
      // Préfixe n° suivi d'un nombre ou chiffre romain
      .replace(/(^|[\s(«])(n°)[ \t]+(\d+|[IVXLCDM]+)\b/gi, `$1$2${NBSP}$3`)
  );
}

/**
 * Insère automatiquement des espaces insécables selon la typographie française
 * sans altérer les URLs `http://` ou `https://`.
 */
export function formatFrenchTypography(text: string): string {
  if (!text) {
    return text;
  }

  return text
    .split(URL_SPLIT_PATTERN)
    .map((part, index) => (index % 2 === 1 ? part : formatNonUrlSegment(part)))
    .join('');
}
