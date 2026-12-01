export function computeMassBalance({ openingStock, verifiedInflow, verifiedOutflow, recordedLosses }) {
  const available = (openingStock || 0) + (verifiedInflow || 0) - (verifiedOutflow || 0) - (recordedLosses || 0);
  const valid = available >= 0;
  return { available, valid };
}