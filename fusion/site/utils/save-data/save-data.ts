/** Whether the reader has asked their browser to use less data. Only Chromium says. */
export const savesData = (): boolean =>
  (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData === true
