import { ChevronLeft, ChevronRight } from '@mui/icons-material';
import {
  Box,
  IconButton,
  Paper,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  TableSortLabel,
  Typography,
} from '@mui/material';
import SimpleDropdown from 'components/Common/SimpleDropdown';
import { FloodStatusIcon } from 'components/MapView/LeftPanel/AnticipatoryActionPanel/FloodStatusIcon';
import { AnticipatoryAction } from 'config/types';
import { setAAFloodSelectedStation } from 'context/anticipatoryAction/AAFloodStateSlice';
import {
  floodStationKey,
  getFloodRiskSeverity,
} from 'context/anticipatoryAction/AAFloodStateSlice/utils';
import { dateRangeSelector } from 'context/mapStateSlice/selectors';
import { useSafeTranslation } from 'i18n';
import { useMemo, useState } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { getFormattedDate } from 'utils/date-utils';
import { useDateLocale } from 'utils/dateLocale';
import { DateFormat } from 'utils/name-utils';

import { aaFloodPanelSx } from '../aaPanelStyles';
import { useAnticipatoryAction } from '../useAnticipatoryAction';
import StationCharts from './StationCharts';

type SortField = 'station_name' | 'date' | 'risk_level';
type SortDirection = 'asc' | 'desc';

const rowsPerPageOptions: [number, string][] = [
  [10, '10'],
  [20, '20'],
  [50, '50'],
  [100, '100'],
];

function AnticipatoryActionFloodPanel() {
  const dispatch = useDispatch();
  const { t } = useSafeTranslation();
  const dateLocale = useDateLocale();
  const { AAData } = useAnticipatoryAction(AnticipatoryAction.flood);
  const { stations, selectedStation, loading, error, stationSummaryData } =
    AAData;
  const { startDate } = useSelector(dateRangeSelector);

  const [sortField, setSortField] = useState<SortField>('risk_level');
  const [sortDirection, setSortDirection] = useState<SortDirection>('desc');
  const [rowsPerPage, setRowsPerPage] = useState<number>(20);
  const [currentPage, setCurrentPage] = useState<number>(0);

  const handleSort = (field: SortField) => {
    if (sortField === field) {
      setSortDirection(sortDirection === 'asc' ? 'desc' : 'asc');
    } else {
      setSortField(field);
      setSortDirection('asc');
    }
  };

  const handleRowClick = (stationName: string) => {
    dispatch(setAAFloodSelectedStation(stationName));
  };

  const handleRowsPerPageChange = (newRowsPerPage: number) => {
    setRowsPerPage(newRowsPerPage);
    setCurrentPage(0);
  };

  const handlePreviousPage = () => {
    setCurrentPage(prev => Math.max(0, prev - 1));
  };

  const handleNextPage = () => {
    const maxPage = Math.ceil(totalStations / rowsPerPage) - 1;
    setCurrentPage(prev => Math.min(maxPage, prev + 1));
  };

  const formatDateForDisplay = (value: string | number | Date) => {
    const d = new Date(value);
    // Normalize to 12:00 UTC to avoid local timezone shifting the calendar date
    d.setUTCHours(12, 0, 0, 0);
    return getFormattedDate(d, DateFormat.DayFirstHyphenMonthName, dateLocale);
  };

  // Filter stations by selected date
  const filteredStations = useMemo(() => {
    if (!startDate) {
      return stations;
    }
    const selectedDateKey = new Date(startDate).toISOString().split('T')[0];
    return stations.filter(station => {
      const avg =
        stationSummaryData?.[
          floodStationKey(station.station_id, station.station_name)
        ];
      const issueDate = avg?.forecast_issue_date
        ? new Date(avg.forecast_issue_date).toISOString().split('T')[0]
        : null;
      return issueDate === selectedDateKey;
    });
  }, [stations, startDate, stationSummaryData]);

  // Get station data for selected date
  const getStationDataForDate = (station: any) => {
    const avg =
      stationSummaryData?.[
        floodStationKey(station.station_id, station.station_name)
      ];
    if (!avg) {
      return null;
    }
    return {
      time: avg.forecast_issue_date,
      risk_level: avg.trigger_status || 'Not exceeded',
      floodStatus: avg.floodStatus,
      phase: avg.phase,
    } as any;
  };

  const sortedStations = [...filteredStations].sort((a, b) => {
    const aData = getStationDataForDate(a);
    const bData = getStationDataForDate(b);

    const aValue: string | number = (() => {
      switch (sortField) {
        case 'station_name':
          return a.station_name;
        case 'date':
          return aData?.time || '';
        case 'risk_level':
          return getFloodRiskSeverity(aData?.floodStatus || aData?.risk_level);
        default:
          return '';
      }
    })();

    const bValue: string | number = (() => {
      switch (sortField) {
        case 'station_name':
          return b.station_name;
        case 'date':
          return bData?.time || '';
        case 'risk_level':
          return getFloodRiskSeverity(bData?.floodStatus || bData?.risk_level);
        default:
          return '';
      }
    })();

    if (aValue < bValue) {
      return sortDirection === 'asc' ? -1 : 1;
    }
    if (aValue > bValue) {
      return sortDirection === 'asc' ? 1 : -1;
    }
    return 0;
  });

  const paginatedStations = useMemo(() => {
    const startIndex = currentPage * rowsPerPage;
    const endIndex = startIndex + rowsPerPage;
    return sortedStations.slice(startIndex, endIndex);
  }, [sortedStations, currentPage, rowsPerPage]);

  const totalStations = sortedStations.length;
  const startIndex = currentPage * rowsPerPage + 1;
  const endIndex = Math.min((currentPage + 1) * rowsPerPage, totalStations);
  const totalPages = Math.ceil(totalStations / rowsPerPage);

  const canGoPrevious = currentPage > 0;
  const canGoNext = currentPage < totalPages - 1;

  const selectedStationData = selectedStation
    ? stations.find(
        station =>
          floodStationKey(station.station_id, station.station_name) ===
          selectedStation,
      )
    : undefined;

  if (loading) {
    return (
      <Box sx={aaFloodPanelSx.container}>
        <Typography>{t('Loading flood data...')}</Typography>
        <TableContainer component={Paper} sx={aaFloodPanelSx.tableContainer}>
          <Table sx={aaFloodPanelSx.table} size="small">
            <TableBody />
          </Table>
        </TableContainer>
      </Box>
    );
  }

  if (error) {
    return (
      <Box sx={aaFloodPanelSx.container}>
        <Typography color="error">
          {t('Error loading flood data: {{error}}', { error })}
        </Typography>
      </Box>
    );
  }

  return (
    <Box sx={aaFloodPanelSx.container}>
      <Typography variant="h6" sx={aaFloodPanelSx.title}>
        {t('River gauge status overview')}
      </Typography>
      <TableContainer component={Paper} sx={aaFloodPanelSx.tableContainer}>
        <Table sx={aaFloodPanelSx.table} size="small">
          <TableHead>
            <TableRow>
              <TableCell
                sx={[aaFloodPanelSx.headerCell, aaFloodPanelSx.stationColumn]}
              >
                <TableSortLabel
                  active={sortField === 'station_name'}
                  direction={
                    sortField === 'station_name' ? sortDirection : 'asc'
                  }
                  onClick={() => handleSort('station_name')}
                >
                  {t('Gauge station')}
                </TableSortLabel>
              </TableCell>
              <TableCell
                sx={[aaFloodPanelSx.headerCell, aaFloodPanelSx.dateColumn]}
              >
                <TableSortLabel
                  active={sortField === 'date'}
                  direction={sortField === 'date' ? sortDirection : 'asc'}
                  onClick={() => handleSort('date')}
                >
                  {t('Date')}
                </TableSortLabel>
              </TableCell>
              <TableCell sx={aaFloodPanelSx.headerCell}>
                <TableSortLabel
                  active={sortField === 'risk_level'}
                  direction={sortField === 'risk_level' ? sortDirection : 'asc'}
                  onClick={() => handleSort('risk_level')}
                >
                  {t('Status')}
                </TableSortLabel>
              </TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {paginatedStations.map(station => {
              const stationData = getStationDataForDate(station);
              const stationKey = floodStationKey(
                station.station_id,
                station.station_name,
              );
              const isSelected = selectedStation === stationKey;
              return (
                <TableRow
                  key={stationKey}
                  sx={[
                    aaFloodPanelSx.row,
                    isSelected && aaFloodPanelSx.selectedRow,
                  ]}
                  onClick={() => handleRowClick(stationKey)}
                >
                  <TableCell sx={aaFloodPanelSx.firstCell}>
                    {station.station_name || '-'}
                  </TableCell>
                  <TableCell sx={aaFloodPanelSx.tableCell}>
                    {stationData ? formatDateForDisplay(stationData.time) : '-'}
                  </TableCell>
                  <TableCell sx={aaFloodPanelSx.tableCell}>
                    {stationData ? (
                      <Box
                        sx={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: 1,
                        }}
                      >
                        <FloodStatusIcon
                          phase={stationData.phase}
                          riskLevel={stationData.risk_level}
                          size={16}
                        />
                        <Typography sx={aaFloodPanelSx.statusLabel}>
                          {stationData.phase ? (
                            <>
                              <span>
                                {t(
                                  stationData.phase === 'activation'
                                    ? 'Activation'
                                    : 'Readiness',
                                )}{' '}
                                ·
                              </span>{' '}
                              <span>{t(stationData.risk_level)}</span>
                            </>
                          ) : (
                            t(stationData.risk_level)
                          )}
                        </Typography>
                      </Box>
                    ) : (
                      <Box
                        sx={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: 1,
                        }}
                      >
                        <FloodStatusIcon riskLevel="No data" size={16} />
                        <Typography>{t('No data')}</Typography>
                      </Box>
                    )}
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </TableContainer>
      <Box sx={aaFloodPanelSx.pagination}>
        <Box sx={aaFloodPanelSx.rowsPerPageContainer}>
          <Typography sx={aaFloodPanelSx.paginationText}>
            {t('Rows per page')}:
          </Typography>
          <SimpleDropdown
            options={rowsPerPageOptions}
            value={rowsPerPage}
            onChange={handleRowsPerPageChange}
            textClass=""
          />
        </Box>
        <Box sx={aaFloodPanelSx.pageNavigation}>
          <IconButton
            onClick={handlePreviousPage}
            disabled={!canGoPrevious}
            size="small"
          >
            <ChevronLeft />
          </IconButton>
          <Typography sx={aaFloodPanelSx.paginationText}>
            {totalStations > 0 ? `${startIndex}-${endIndex}` : '0-0'} {t('of')}{' '}
            {totalStations}
          </Typography>
          <IconButton
            onClick={handleNextPage}
            disabled={!canGoNext}
            size="small"
          >
            <ChevronRight />
          </IconButton>
        </Box>
      </Box>

      {/* Show charts when a station is selected and found in current stations list */}
      {selectedStationData && (
        <StationCharts
          station={selectedStationData}
          onClose={() => dispatch(setAAFloodSelectedStation(''))}
        />
      )}
    </Box>
  );
}

export default AnticipatoryActionFloodPanel;
