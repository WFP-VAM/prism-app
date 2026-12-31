import {
  cogLoadingKey,
  getExpectedCogLoadingKeys,
} from './cogLoadingScopeContext';

describe('cogLoadingScopeContext', () => {
  it('uses the plain layer id outside export', () => {
    expect(cogLoadingKey('', 'ftw_field_density')).toBe('ftw_field_density');
  });

  it('scopes the key for export instances', () => {
    expect(cogLoadingKey('export', 'ftw_field_density')).toBe(
      'export:ftw_field_density',
    );
  });

  it('expects only COG layers, with scoped keys', () => {
    expect(
      getExpectedCogLoadingKeys([
        { id: 'ftw_field_density', type: 'cog' },
        { id: 'rainfall_dekad', type: 'wms' },
        { id: 'boundary', type: 'admin_level_data' },
      ]),
    ).toEqual(['export:ftw_field_density']);
  });
});
