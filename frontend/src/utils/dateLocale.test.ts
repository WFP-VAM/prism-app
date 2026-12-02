import { resolveDateLocale } from './dateLocale';

describe('resolveDateLocale', () => {
  it('follows the browser English variant when English is selected', () => {
    expect(resolveDateLocale('en', ['en-GB', 'en-US'])).toBe('en-GB');
    expect(resolveDateLocale('en', ['en-US'])).toBe('en-US');
    expect(resolveDateLocale('en', ['fr-FR', 'en-AU'])).toBe('en-AU');
  });

  it('falls back to en-GB when the browser has no English locale', () => {
    expect(resolveDateLocale('en', ['fr-FR'])).toBe('en-GB');
    expect(resolveDateLocale('en', [])).toBe('en-GB');
  });

  it('uses the translation date_locale for other languages', () => {
    expect(resolveDateLocale('fr', ['en-US'])).toBe('fr');
  });
});
