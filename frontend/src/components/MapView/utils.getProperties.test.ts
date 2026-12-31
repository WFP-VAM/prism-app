import { AdminCodeString, AdminLevelType } from 'config/types';

jest.mock('config/utils', () => ({
  ...jest.requireActual('config/utils'),
  getBoundaryLayersByAdminLevel: () => ({
    adminLevelCodes: ['adm0', 'adm1'],
  }),
}));

// Admin levels are 0-based in multi-country deployments.
jest.mock('utils/universal-country-admin', () => ({
  ...jest.requireActual('utils/universal-country-admin'),
  getEffectiveMultiCountry: () => true,
}));

import { getProperties } from './utils';

const code = (id: string) => id as AdminCodeString;
const level = (n: number) => n as AdminLevelType;

describe('getProperties', () => {
  const first = { adm0: 1, adm1: '11', name: 'first' };
  const second = { adm0: 1, adm1: '12', name: 'second' };
  const data = {
    features: [
      { properties: null },
      { properties: first },
      { properties: second },
    ],
  } as any;

  it('finds the first area with the code, at each level', () => {
    expect(getProperties(data, code('12'), level(1))).toBe(second);
    expect(getProperties(data, code('1'), level(0))).toBe(first);
    expect(getProperties(data, code('99'), level(1))).toEqual({});
  });

  it('does not mix up two boundary datasets', () => {
    const other = { adm0: 2, adm1: '12', name: 'other' };
    getProperties(data, code('12'), level(1));
    expect(
      getProperties(
        { features: [{ properties: other }] } as any,
        code('12'),
        level(1),
      ),
    ).toBe(other);
  });

  it('reads the features once, however many areas are looked up', () => {
    let reads = 0;
    const features = Array.from({ length: 50 }, (_, i) => ({
      get properties() {
        reads += 1;
        return { adm0: 1, adm1: String(i) };
      },
    }));
    for (let i = 0; i < 50; i += 1) {
      getProperties({ features } as any, code(String(i)), level(1));
    }
    expect(reads).toBe(50);
  });
});
