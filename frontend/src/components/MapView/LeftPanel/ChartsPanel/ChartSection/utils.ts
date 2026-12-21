// returns startDate and endDate as part of result
// Works on UTC days: at 12:00 UTC the local day is already the next one at
// UTC+12 and beyond, so local setDate would land on the 10th, 20th and 31st.
export function generateDateStrings(startDate: Date, endDate: Date) {
  const result = [];
  const interval = [1, 11, 21];
  const currentDate = new Date(startDate);
  currentDate.setUTCHours(12, 0, 0, 0);
  endDate.setUTCHours(12, 0, 0, 0);

  while (currentDate <= endDate) {
    for (let i = 0; i < 3; i++) {
      currentDate.setUTCDate(interval[i]);
      const formattedDate = currentDate.toISOString().split('T')[0];

      if (currentDate > startDate && currentDate <= endDate) {
        result.push(formattedDate);
      }
    }

    currentDate.setUTCDate(1);
    currentDate.setUTCMonth(currentDate.getUTCMonth() + 1);
  }

  return result;
}
