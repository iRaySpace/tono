import { describe, expect, it } from 'vitest';
import {
  isReservedSlug,
  nextAvailableSlug,
  slugBase,
  slugify,
} from '../../src/common/slug.js';

/**
 * This used to be `slugify()` / `next_available_slug()` in plpgsql, where the
 * only way to exercise it was a live database. These are the cases that were
 * previously argued about in SQL comments.
 */
describe('slugify', () => {
  it('lowercases and joins words with a single dash', () => {
    expect(slugify('Melody Music School')).toBe('melody-music-school');
  });

  it('collapses runs of punctuation into one dash', () => {
    expect(slugify('Do   Re -- Mi!!! Studio')).toBe('do-re-mi-studio');
  });

  it('trims leading and trailing dashes', () => {
    expect(slugify('  ¡Ritmo!  ')).toBe('ritmo');
  });

  it('returns an empty string for a name with nothing slugifiable', () => {
    expect(slugify('!!!')).toBe('');
    expect(slugify(null)).toBe('');
  });
});

describe('slugBase', () => {
  it('falls back when the name slugifies to nothing', () => {
    expect(slugBase('###')).toBe('school');
  });
});

describe('isReservedSlug', () => {
  it('rejects handles that would collide with our own routes', () => {
    expect(isReservedSlug('admin')).toBe(true);
    expect(isReservedSlug('api')).toBe(true);
    expect(isReservedSlug('melody-music-school')).toBe(false);
  });
});

describe('nextAvailableSlug', () => {
  it('uses the plain slug when nothing has claimed it', () => {
    expect(nextAvailableSlug('Melody Music School', [])).toBe('melody-music-school');
  });

  it('suffixes past a taken slug', () => {
    expect(nextAvailableSlug('Melody', ['melody'])).toBe('melody-2');
  });

  it('keeps counting past a run of taken suffixes', () => {
    expect(nextAvailableSlug('Melody', ['melody', 'melody-2', 'melody-3'])).toBe(
      'melody-4',
    );
  });

  it('skips a reserved word rather than handing out /admin', () => {
    expect(nextAvailableSlug('Admin', [])).toBe('admin-2');
  });

  it('starts from the fallback base for an unslugifiable name', () => {
    expect(nextAvailableSlug('###', ['school'])).toBe('school-2');
  });

  it('ignores taken slugs that share no base', () => {
    expect(nextAvailableSlug('Melody', ['rivera', 'rivera-2'])).toBe('melody');
  });
});
