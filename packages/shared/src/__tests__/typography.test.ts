import { describe, expect, it } from 'vitest';
import { formatFrenchTypography } from '../index.js';

const NBSP = '\u00A0';

describe('formatFrenchTypography', () => {
  it('formats French guillemets and question mark without orphans', () => {
    const input = 'Quel duo français casqué a composé « Get Lucky » et « One More Time » ?';
    const expected = `Quel duo français casqué a composé «${NBSP}Get Lucky${NBSP}» et «${NBSP}One More Time${NBSP}»${NBSP}?`;
    expect(formatFrenchTypography(input)).toBe(expected);
  });

  it('adds NBSP before high punctuation, percent, and euro signs', () => {
    expect(formatFrenchTypography('Attention !')).toBe(`Attention${NBSP}!`);
    expect(formatFrenchTypography('Rappel : 50 % ou 20 € ; merci !')).toBe(
      `Rappel${NBSP}: 50${NBSP}% ou 20${NBSP}€${NBSP}; merci${NBSP}!`,
    );
  });

  it('keeps digit groups and common units together without gluing ordinary words', () => {
    expect(formatFrenchTypography('2 400 pts en 15 s')).toBe(
      `2${NBSP}400${NBSP}pts en 15${NBSP}s`,
    );
    expect(formatFrenchTypography('120 km/h, 42,195 km, 25 °C, 70 kg, 12 cm, 5 m, 500 g, 3 h, 10 min')).toBe(
      `120${NBSP}km/h, 42,195${NBSP}km, 25${NBSP}°C, 70${NBSP}kg, 12${NBSP}cm, 5${NBSP}m, 500${NBSP}g, 3${NBSP}h, 10${NBSP}min`,
    );
    expect(formatFrenchTypography('1 250 000')).toBe(`1${NBSP}250${NBSP}000`);
    expect(formatFrenchTypography('5 maisons')).toBe('5 maisons');
  });

  it('keeps royal names and common prefixes attached to numerals', () => {
    expect(formatFrenchTypography('Louis XIV, François Ier, Napoléon III')).toBe(
      `Louis${NBSP}XIV, François${NBSP}Ier, Napoléon${NBSP}III`,
    );
    expect(formatFrenchTypography('Voir n° 12, chapitre 4, tome II, acte V')).toBe(
      `Voir n°${NBSP}12, chapitre${NBSP}4, tome${NBSP}II, acte${NBSP}V`,
    );
  });

  it('does not alter http or https URLs', () => {
    const input = 'Rejoins ici : https://example.com:8080/test?x=1 !';
    const expected = `Rejoins ici${NBSP}: https://example.com:8080/test?x=1${NBSP}!`;
    expect(formatFrenchTypography(input)).toBe(expected);

    const lan = 'URL : http://192.168.1.78:5173/play';
    expect(formatFrenchTypography(lan)).toBe(`URL${NBSP}: http://192.168.1.78:5173/play`);
  });
});
