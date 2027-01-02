const GOLD_SUFFIXES = ['', 'k', 'M', 'B', 'T', 'Qa', 'Qi', 'Sx', 'Sp', 'Oc', 'No'];

export function formatGold(value) {
  const amount = Number(value);
  if (!Number.isFinite(amount)) return '0';
  const sign = amount < 0 ? '−' : '';
  const absolute = Math.abs(amount);
  if (absolute < 1000) return `${sign}${Math.round(absolute).toLocaleString('en-US')}`;

  const tier = Math.min(GOLD_SUFFIXES.length - 1, Math.floor(Math.log(absolute) / Math.log(1000)));
  const scaled = absolute / (1000 ** tier);
  const rounded = Number(scaled.toPrecision(3));
  if (rounded >= 1000 && tier < GOLD_SUFFIXES.length - 1) {
    return `${sign}${Number((rounded / 1000).toPrecision(3))}${GOLD_SUFFIXES[tier + 1]}`;
  }
  return `${sign}${rounded}${GOLD_SUFFIXES[tier]}`;
}

if (typeof window !== 'undefined') window.formatGold = formatGold;
