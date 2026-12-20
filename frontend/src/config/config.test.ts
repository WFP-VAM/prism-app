import fg from 'fast-glob';
import fs from 'fs';
import { mergeWith } from 'lodash';

import { extractTranslationItems } from './config.test.utils';
import {
  configMap,
  Country,
  getRawLayers,
  getTranslation,
  mergeChartData,
} from './index';

function loadTranslationKeys(): Set<string> {
  const translationKeyRegex = /[ {]t\('([^']+)'\)/g;
  const files = fg.sync('./src/**/*.{ts,tsx}');
  const translationKeys = new Set<string>();

  files.forEach(file => {
    const content = fs.readFileSync(file, 'utf8');
    let match;

    while ((match = translationKeyRegex.exec(content)) !== null) {
      translationKeys.add(match[1]);
    }
  });

  return translationKeys;
}

describe('Config Map', () => {
  it('should have necessary data for each country', () => {
    Object.keys(configMap).forEach(country => {
      const countryConfig = configMap[country as Country];
      expect(countryConfig).toHaveProperty('defaultBoundariesFile');
      expect(countryConfig).toHaveProperty('rawTables');
      expect(countryConfig).toHaveProperty('rawReports');
      expect(countryConfig).toHaveProperty('appConfig');
      expect(countryConfig).toHaveProperty('rawLayers');
    });
  });

  it('should have translations with correct depth', () => {
    Object.keys(configMap).forEach(country => {
      const config = configMap[country as Country];
      const layers = getRawLayers(country as Country, true);
      const translation = getTranslation(country as Country);
      // Translation keys in the code
      const translationKeys = loadTranslationKeys();

      // TODO - activate translation for reports and tables
      // const reports = config.rawReports;
      // const tables = config.rawTables;

      // All the elements need translation and should appear at least once in the translations:
      /**
       * - All the keys in config.categories
       * - All the key
       */
      let itemsToTranslate: string[] = [];

      // const legendLabels = jp.query(layers, '$..legend[*].label');

      itemsToTranslate = [
        ...Array.from(translationKeys),
        ...extractTranslationItems(config.appConfig, layers),
      ];
      // Deduplicate items using a Set

      itemsToTranslate = Array.from(new Set(itemsToTranslate));

      Object.entries(translation).forEach(([key, value]) => {
        if (key === 'en' && country !== 'mozambbique') {
          // return early so we only test for English keys once
          return;
        }
        if (key === 'en') {
          itemsToTranslate = Array.from(new Set(translationKeys));
        }
        // compare translation with itemsToTranslate
        const missingFields: string[] = [];
        itemsToTranslate.forEach(item => {
          if (
            item !== '' &&
            !Object.prototype.hasOwnProperty.call(value, item)
          ) {
            missingFields.push(item);
          }
        });
        if (missingFields.length > 0) {
          // Create an array to hold the table data
          const tableData: { [key: string]: string }[] = [];

          // Populate the table data with missing fields
          missingFields.forEach(field => {
            const row: { [key: string]: string } = {
              [`Missing Fields: ${country} - ${key}`]: `${field.slice(0, 64)}${field.length > 64 ? '...' : ''}`,
            };

            tableData.push(row);
          });

          // Print the table to the console
          // eslint-disable-next-line no-console
          console.table(tableData);

          // utility to print the missing fields as an exploitable JSON object
          // if (key === 'fr') {
          //   // eslint-disable-next-line no-console
          //   console.log(
          //     JSON.stringify(
          //       Object.fromEntries(missingFields.map(field => [field, field])),
          //     ),
          //   );
          // }
        }
        // TODO - activate this assertion once all translations are complete
        // expect(missingFields).toEqual([]);
      });
    });
  });
});

describe('Chart config', () => {
  const countries = Object.keys(configMap) as Country[];

  const chartLayersFor = (country: Country) =>
    Object.entries(getRawLayers(country)).filter(
      ([, layer]) => layer.chart_data,
    );

  // First-feature properties of each local boundary file used by a country.
  const boundaryPropertiesFor = (country: Country) =>
    Object.values(getRawLayers(country))
      .filter(layer => layer.type === 'boundary' && layer.path)
      .map(layer => `./public/${layer.path.replace(/^\//, '')}`)
      .filter(file => fs.existsSync(file))
      .map(
        file =>
          JSON.parse(fs.readFileSync(file, 'utf8')).features[0]?.properties ??
          {},
      );

  it('resolves levels, fields and type for every chart layer', () => {
    countries.forEach(country => {
      chartLayersFor(country).forEach(([key, layer]) => {
        const { levels, fields, type } = layer.chart_data;
        const context = `${country}/${key}`;
        expect([context, levels?.length > 0]).toEqual([context, true]);
        expect([context, fields?.length > 0]).toEqual([context, true]);
        expect([context, Boolean(type)]).toEqual([context, true]);
      });
    });
  });

  it('uses chart level ids that exist in the boundary file', () => {
    countries.forEach(country => {
      const boundaryProperties = boundaryPropertiesFor(country);
      if (boundaryProperties.length === 0) {
        // Boundary files hosted remotely (e.g. global, universal).
        return;
      }
      chartLayersFor(country).forEach(([key, layer]) => {
        layer.chart_data.levels.forEach(({ id }: { id: string }) => {
          const found = boundaryProperties.some(props => id in props);
          expect([`${country}/${key}`, id, found]).toEqual([
            `${country}/${key}`,
            id,
            true,
          ]);
        });
      });
    });
  });

  it('drops shared chart_data for countries without chartLevels', () => {
    // cuba uses rainfall_dekad, which has shared chart_data, but no chartLevels.
    expect(getRawLayers('cuba').rainfall_dekad.chart_data).toBeUndefined();
  });

  it('fills levels from chartLevels in prism.json', () => {
    expect(getRawLayers('mozambique').rainfall_dekad.chart_data.levels).toEqual(
      configMap.mozambique.appConfig.chartLevels,
    );
  });

  it('replaces shared chart fields instead of merging by index', () => {
    const shared = {
      chart_data: {
        type: 'line',
        fields: [{ key: 'rfq', maxValue: 300 }, { key: 'avg' }],
      },
    };
    const country = { chart_data: { fields: [{ key: 'other' }] } };
    const merged = mergeWith({}, shared, country, mergeChartData);
    expect(merged.chart_data).toEqual({
      type: 'line',
      fields: [{ key: 'other' }],
    });
    expect(merged.chart_data.fields).not.toBe(country.chart_data.fields);
  });

  it('does not share chart arrays with the shared config', () => {
    const a = getRawLayers('mozambique').rainfall_dekad.chart_data;
    const b = getRawLayers('zambia').rainfall_dekad.chart_data;
    expect(a.fields).toEqual(b.fields);
    expect(a.fields).not.toBe(b.fields);
  });
});
