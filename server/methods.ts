// rate = how many BDT equal 1 unit of the settlement currency. Editable in the admin panel.
export const METHODS = [
  { id: 'bkash', name: 'bKash', unit: 'BDT', rate: 1, ref: 'bKash TrxID' },
  { id: 'nagad', name: 'Nagad', unit: 'BDT', rate: 1, ref: 'Nagad Transaction ID' },
  { id: 'binance', name: 'Binance Pay', unit: 'USDT', rate: 120, ref: 'Binance Order ID' },
  { id: 'usdt_trc20', name: 'USDT (TRC20)', unit: 'USDT', rate: 120, ref: 'Transaction hash' },
  { id: 'usdt_bep20', name: 'USDT (BEP20)', unit: 'USDT', rate: 120, ref: 'Transaction hash' },
  { id: 'ltc', name: 'Litecoin', unit: 'LTC', rate: 11500, ref: 'Transaction hash' },
  { id: 'sol', name: 'Solana', unit: 'SOL', rate: 21500, ref: 'Transaction signature' },
] as const;

export function amountDue(amountBdt: number, unit: string, rate: number): string {
  if (unit === 'BDT') return `${amountBdt} BDT`;
  const decimals = unit === 'USDT' ? 2 : 5;
  const factor = 10 ** decimals;
  // Round up so the shop is never underpaid by rounding.
  return `${(Math.ceil((amountBdt / rate) * factor - 1e-9) / factor).toFixed(decimals)} ${unit}`;
}
