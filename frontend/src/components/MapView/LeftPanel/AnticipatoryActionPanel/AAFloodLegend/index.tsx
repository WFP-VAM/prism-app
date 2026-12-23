import { Visibility } from '@mui/icons-material';
import { Box, Divider, Typography } from '@mui/material';
import { useFilteredFloodStations } from 'components/MapView/Layers/AnticipatoryActionFloodLayer/useFilteredFloodStations';
import { AAFloodDataSelector } from 'context/anticipatoryAction/AAFloodStateSlice';
import { dateRangeSelector } from 'context/mapStateSlice/selectors';
import { useSafeTranslation } from 'i18n';
import { black } from 'muiTheme';
import { useSelector } from 'react-redux';

import { aaFloodLegendSx } from '../aaPanelStyles';
import { FloodStatusIcon } from '../FloodStatusIcon';

const PHASE_SEVERITIES = ['Severe', 'Moderate', 'Bankfull'] as const;

function AAFloodLegend() {
  const { t } = useSafeTranslation();
  const { stationSummaryData } = useSelector(AAFloodDataSelector);
  const { startDate } = useSelector(dateRangeSelector);
  // Summaries are cached across dates. Judge the day on screen, not leftovers
  // from a date visited earlier.
  const summaries = useFilteredFloodStations(stationSummaryData, startDate);
  // Wide legacy files have a severity only. Active and Readiness do not apply.
  const isLegacy =
    summaries.length > 0 && summaries.every(station => station.legacy);

  const phases = [
    {
      label: 'Active',
      hint: '(activation trigger)',
      variant: 'alert' as const,
    },
    {
      label: 'Readiness',
      hint: '(readiness trigger)',
      variant: 'clock' as const,
    },
  ];

  const handleGlofasClick = () => {
    window.open('https://global-flood.emergency.copernicus.eu/', '_blank');
  };

  return (
    <div>
      <Box sx={aaFloodLegendSx.header}>
        <Box sx={aaFloodLegendSx.title}>
          <Visibility style={{ color: black }} />
          <Typography variant="h3" style={{ fontWeight: 'bold' }}>
            {t('Legend')}
          </Typography>
        </Box>
      </Box>

      <Typography sx={aaFloodLegendSx.sectionTitle}>
        {t('Riverine flood forecast')}
      </Typography>

      {isLegacy
        ? PHASE_SEVERITIES.map(severity => (
            <Box key={severity} sx={aaFloodLegendSx.itemWrapper}>
              <FloodStatusIcon riskLevel={severity} size={12} />
              <Typography sx={aaFloodLegendSx.itemText}>
                {t(severity)}
              </Typography>
            </Box>
          ))
        : phases.map(({ label, hint, variant }) => (
            <div key={label}>
              <Typography sx={aaFloodLegendSx.groupTitle}>
                {`${t(label)} `}
                <Box component="span" sx={aaFloodLegendSx.groupHint}>
                  {t(hint)}
                </Box>
              </Typography>
              {PHASE_SEVERITIES.map(severity => (
                <Box
                  key={`${label}-${severity}`}
                  sx={aaFloodLegendSx.itemWrapper}
                >
                  <FloodStatusIcon
                    phase={variant === 'alert' ? 'activation' : 'readiness'}
                    riskLevel={severity}
                    size={18}
                  />
                  <Typography sx={aaFloodLegendSx.itemText}>
                    {`${t(label)} — ${t(severity)}`}
                  </Typography>
                </Box>
              ))}
            </div>
          ))}

      <Box sx={aaFloodLegendSx.itemWrapper} style={{ marginTop: '0.65rem' }}>
        <FloodStatusIcon riskLevel="Not exceeded" size={12} />
        <Typography sx={aaFloodLegendSx.itemText}>
          {t('Not exceeded')}
        </Typography>
      </Box>
      <Box sx={aaFloodLegendSx.itemWrapper}>
        <FloodStatusIcon riskLevel="No data" size={12} />
        <Typography sx={aaFloodLegendSx.itemText}>{t('No data')}</Typography>
      </Box>

      <Divider sx={aaFloodLegendSx.divider} />

      <Typography sx={aaFloodLegendSx.description}>
        {t(
          'Probability of flooding at various severity categories based on GloFAS data. Visit',
        )}{' '}
        <Box
          component="span"
          sx={aaFloodLegendSx.link}
          onClick={handleGlofasClick}
          role="button"
          tabIndex={0}
          onKeyDown={e => {
            if (e.key === 'Enter' || e.key === ' ') {
              handleGlofasClick();
            }
          }}
        >
          {t('GloFAS')}
        </Box>{' '}
        {t('to learn more about flood forecasting models.')}
      </Typography>
    </div>
  );
}

export default AAFloodLegend;
