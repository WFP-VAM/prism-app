import { TimeZone } from 'timezone-mock';

export const timezones: TimeZone[] = [
  'UTC',
  'US/Pacific',
  'Etc/GMT-1',
  'Etc/GMT+1',
  'Etc/GMT+6',
  // special case GMT+10:30
  'Australia/Adelaide',
  // UTC+12 to UTC+14, where 12:00 UTC is already the next local day
  'Etc/GMT-12',
  'Etc/GMT-13',
  'Etc/GMT-14',
];
