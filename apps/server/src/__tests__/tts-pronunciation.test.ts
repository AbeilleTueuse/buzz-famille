import { describe, expect, it } from 'vitest';
import { normalizeFrenchTtsPronunciation } from '../tts/pronunciation.js';

describe('normalizeFrenchTtsPronunciation', () => {
  it('corrige les mots à consonnes muettes (cerf, nerf, faon, taon, paon)', () => {
    expect(
      normalizeFrenchTtsPronunciation(
        'Quel mot peut désigner le nouveau né du cerf, du chevreuil ou du daim ?',
      ),
    ).toBe('Quel mot peut désigner le nouveau né du cère, du chevreuil ou du daim ?');
    expect(normalizeFrenchTtsPronunciation('Les cerfs de la forêt')).toBe(
      'Les cère de la forêt',
    );
    expect(normalizeFrenchTtsPronunciation('Cerf majestueux')).toBe('Cère majestueux');
    expect(normalizeFrenchTtsPronunciation('Un cerf-volant bleu')).toBe('Un cère-volant bleu');
    expect(normalizeFrenchTtsPronunciation('Le nerf optique et les nerfs')).toBe(
      'Le nère optique et les nère',
    );
    expect(normalizeFrenchTtsPronunciation('Un faon, un taon et un paon')).toBe(
      'Un fan, un ton et un pan',
    );
  });

  it('corrige œufs et bœufs uniquement au pluriel sans toucher au singulier', () => {
    expect(normalizeFrenchTtsPronunciation('Il casse les œufs et des bœufs.')).toBe(
      'Il casse les eu et des beu.',
    );
    expect(normalizeFrenchTtsPronunciation("Une douzaine d'œufs")).toBe("Une douzaine d'eu");
    expect(normalizeFrenchTtsPronunciation("Un œuf à la coque et un bœuf")).toBe(
      'Un œuf à la coque et un bœuf',
    );
  });

  it('corrige les noms propres pièges (Metz, Auxerre, Chamonix)', () => {
    expect(normalizeFrenchTtsPronunciation('De Metz à Auxerre en passant par Chamonix')).toBe(
      'De Messe à Aussère en passant par Chamoni',
    );
  });

  it('préserve les phrases normales et les mots qui contiennent un préfixe proche', () => {
    expect(normalizeFrenchTtsPronunciation('Du cerfeuil frais, un nerf, et un air énervé.')).toBe(
      'Du cerfeuil frais, un nère, et un air énervé.',
    );
    const untouched = "Quelle spécialité charcutière de Vire est faite à base de chaudin de porc ?";
    expect(normalizeFrenchTtsPronunciation(untouched)).toBe(untouched);
  });
});
