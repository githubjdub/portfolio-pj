// The days the big economic news comes out, from the official calendars. The data check asks for next year's dates in time:
//   https://www.federalreserve.gov/monetarypolicy/fomccalendars.htm
//   https://www.bls.gov/schedule/news_release/cpi.htm
//   https://www.bls.gov/schedule/news_release/empsit.htm

/** Days the Fed decides on interest rates (2 pm in New York). The meeting of October 26–27, 2027 is about strategy, without a decision. */
export const RATES = ['2026-01-28', '2026-03-18', '2026-04-29', '2026-06-17', '2026-07-29', '2026-09-16', '2026-10-28', '2026-12-09',
  '2027-01-27', '2027-03-17', '2027-04-28', '2027-06-09', '2027-07-28', '2027-09-15', '2027-11-17', '2028-01-26'];

/** The inflation report of each month, and the day it comes out (8:30 am in New York). */
export const PRICES = { '2026-11': '2026-12-10', '2026-12': '2027-01-13', '2027-01': '2027-02-11', '2027-02': '2027-03-10', '2027-03': '2027-04-13', '2027-04': '2027-05-12', '2027-05': '2027-06-10', '2027-06': '2027-07-14',
  '2027-07': '2027-08-11', '2027-08': '2027-09-14', '2027-09': '2027-10-14', '2027-10': '2027-11-10', '2027-11': '2027-12-10' };

/** The jobs report of each month, and the day it comes out (8:30 am in New York). */
export const JOBS = { '2026-11': '2026-12-04', '2026-12': '2027-01-08', '2027-01': '2027-02-05', '2027-02': '2027-03-05', '2027-03': '2027-04-02', '2027-04': '2027-05-07', '2027-05': '2027-06-04', '2027-06': '2027-07-02',
  '2027-07': '2027-08-06', '2027-08': '2027-09-03', '2027-09': '2027-10-08', '2027-10': '2027-11-05', '2027-11': '2027-12-03' };
