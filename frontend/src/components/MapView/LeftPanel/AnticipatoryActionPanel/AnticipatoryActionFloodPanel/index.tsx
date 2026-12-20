import {
  Box,
  createStyles,
  IconButton,
  makeStyles,
  Paper,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  TableSortLabel,
  Typography,
} from '@material-ui/core';
import { ChevronLeft, ChevronRight } from '@material-ui/icons';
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
import { cyanBlue } from 'muiTheme';
import { useMemo, useState } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { getFormattedDate } from 'utils/date-utils';
import { useDateLocale } from 'utils/dateLocale';
import { DateFormat } from 'utils/name-utils';

import { useAnticipatoryAction } from '../useAnticipatoryAction';
import { TABLE_WIDTH } from './constants';
import StationCharts from './StationCharts';

const useStyles = makeStyles(() =>
  createStyles({
    container: {
      // Fixed width so long station names wrap instead of widening the
      // drawer under the station detail pane, which is placed next to it.
      width: TABLE_WIDTH + 32,
      padding: '1rem',
      boxSizing: 'border-box',
      // Fill the drawer (80vh) and lay out title, table and pagination as a
      // column so the pagination never sits on top of the table.
      height: '80vh',
      display: 'flex',
      flexDirection: 'column',
    },
    title: {
      marginBottom: '1rem',
      fontWeight: 'bold',
    },
    tableContainer: {
      flex: '1 1 auto',
      minHeight: 0,
      overflow: 'auto',
    },
    table: {
      width: '100%',
      tableLayout: 'fixed',
      // Tighter than MUI's default 24px right padding so the status column
      // has room for longer translations (e.g. Portuguese).
      '& .MuiTableCell-root': {
        padding: '6px 8px',
      },
      '& .MuiTableCell-root:first-child': {
        paddingLeft: 16,
      },
    },
    stationColumn: {
      width: '36%',
    },
    dateColumn: {
      width: 96,
    },
    statusLabel: {
      // Break between phase and level, never inside either one.
      '& > span': {
        whiteSpace: 'nowrap',
      },
    },
    headerCell: {
      backgroundColor: '#f1f1f1', // Gray header background
      color: '#000',
      '& .MuiTableSortLabel-root.MuiTableSortLabel-active': {
        color: '#333 !important',
      },
    },
    row: {
      cursor: 'pointer',
      '&:hover': {
        backgroundColor: '#f5f5f5',
      },
      '&:nth-of-type(even)': {
        backgroundColor: '#f9f9f9', // Very light gray for even rows
      },
      '&:nth-of-type(odd)': {
        backgroundColor: '#ffffff', // White for odd rows
      },
    },
    selectedRow: {
      backgroundColor: `${cyanBlue} !important`,
      '& $firstCell': {
        color: '#000000', // Black text for first cell when selected
      },
    },
    tableCell: {
      color: '#000000', // Black text color
    },
    firstCell: {
      color: `${cyanBlue}`,
      fontWeight: 'bold',
      overflowWrap: 'anywhere',
    },
    pagination: {
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'space-between',
      flexShrink: 0,
      paddingTop: '0.5rem',
      color: '#666',
    },
    rowsPerPageContainer: {
      display: 'flex',
      alignItems: 'center',
      gap: '0.5rem',
    },
    pageNavigation: {
      display: 'flex',
      alignItems: 'center',
      gap: '0.5rem',
    },
  }),
);

type SortField = 'station_name' | 'date' | 'risk_level';
type SortDirection = 'asc' | 'desc';

const rowsPerPageOptions: [number, string][] = [
  [10, '10'],
  [20, '20'],
  [50, '50'],
  [100, '100'],
];

function AnticipatoryActionFloodPanel() {
  const classes = useStyles();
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
      <div className={classes.container}>
        <Typography>{t('Loading flood data...')}</Typography>
        <TableContainer component={Paper} className={classes.tableContainer}>
          <Table className={classes.table} size="small">
            <TableBody />
          </Table>
        </TableContainer>
      </div>
    );
  }

  if (error) {
    return (
      <div className={classes.container}>
        <Typography color="error">
          {t('Error loading flood data: {{error}}', { error })}
        </Typography>
      </div>
    );
  }

  return (
    <div className={classes.container}>
      <Typography variant="h6" className={classes.title}>
        {t('River gauge status overview')}
      </Typography>
      <TableContainer component={Paper} className={classes.tableContainer}>
        <Table className={classes.table} size="small">
          <TableHead>
            <TableRow>
              <TableCell
                className={`${classes.headerCell} ${classes.stationColumn}`}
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
                className={`${classes.headerCell} ${classes.dateColumn}`}
              >
                <TableSortLabel
                  active={sortField === 'date'}
                  direction={sortField === 'date' ? sortDirection : 'asc'}
                  onClick={() => handleSort('date')}
                >
                  {t('Date')}
                </TableSortLabel>
              </TableCell>
              <TableCell className={classes.headerCell}>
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
              return (
                <TableRow
                  key={floodStationKey(
                    station.station_id,
                    station.station_name,
                  )}
                  className={`${classes.row} ${
                    selectedStation ===
                    floodStationKey(station.station_id, station.station_name)
                      ? classes.selectedRow
                      : ''
                  }`}
                  onClick={() =>
                    handleRowClick(
                      floodStationKey(station.station_id, station.station_name),
                    )
                  }
                >
                  <TableCell className={classes.firstCell}>
                    {station.station_name || '-'}
                  </TableCell>
                  <TableCell className={classes.tableCell}>
                    {stationData ? formatDateForDisplay(stationData.time) : '-'}
                  </TableCell>
                  <TableCell className={classes.tableCell}>
                    {stationData ? (
                      <div
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: 8,
                        }}
                      >
                        <FloodStatusIcon
                          phase={stationData.phase}
                          riskLevel={stationData.risk_level}
                          size={16}
                        />
                        <Typography className={classes.statusLabel}>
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
                      </div>
                    ) : (
                      <div
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: 8,
                        }}
                      >
                        <FloodStatusIcon riskLevel="No data" size={16} />
                        <Typography>{t('No data')}</Typography>
                      </div>
                    )}
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </TableContainer>
      <Box className={classes.pagination}>
        <Box className={classes.rowsPerPageContainer}>
          <Typography>{t('Rows per page')}:</Typography>
          <SimpleDropdown
            options={rowsPerPageOptions}
            value={rowsPerPage}
            onChange={handleRowsPerPageChange}
            textClass=""
          />
        </Box>
        <Box className={classes.pageNavigation}>
          <IconButton
            onClick={handlePreviousPage}
            disabled={!canGoPrevious}
            size="small"
          >
            <ChevronLeft />
          </IconButton>
          <Typography>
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
    </div>
  );
}

export default AnticipatoryActionFloodPanel;
