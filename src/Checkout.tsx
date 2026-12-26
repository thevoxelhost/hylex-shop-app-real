import { useEffect, useState, type FormEvent } from 'react';
import { api } from './api.ts';
import { amountDue } from '../server/methods.ts';

type Method = { id: string; name: string; unit: string; rate: number; account: string; ref: string };
type Saved = { code: string; token: string };
type Order = { code: string; item: string; amount_due: string; reference: string; status: 'pending' | 'approved' | 'rejected'; admin_note: string };

const KEY = 'hylex_orders';
const load = (): Saved[] => { try { return JSON.parse(localStorage.getItem(KEY) ?? '[]'); } catch { return []; } };
const STATUS = { pending: ['Waiting for verification', 'text-amber-400'], approved: ['Payment approved', 'text-green-400'], rejected: ['Payment rejected', 'text-red-400'] } as const;

export default function Checkout() {
  const params = new URLSearchParams(location.search);
  const [methods, setMethods] = useState<Method[] | null>(null);
  const [selected, setSelected] = useState('');
  const [form, setForm] = useState({ item: params.get('item') ?? '', amountBdt: params.get('amount') ?? '', name: '', contact: '', reference: '', note: '' });
  const [saved, setSaved] = useState<Saved[]>(load);
  const [orders, setOrders] = useState<Order[]>([]);
  const [tab, setTab] = useState<'pay' | 'orders'>('pay');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => { api<Method[]>('/api/methods').then(setMethods).catch((e) => { setMethods([]); setError(e.message); }); }, []);
  useEffect(() => {
    if (tab !== 'orders') return;
    const refresh = () => Promise.allSettled(saved.map((s) => api<Order>('/api/orders/status', s)))
      .then((r) => setOrders(r.flatMap((x) => (x.status === 'fulfilled' ? [x.value] : []))));
    refresh();
    const timer = setInterval(refresh, 30_000);
    return () => clearInterval(timer);
  }, [tab, saved]);

  const method = methods?.find((m) => m.id === selected) ?? methods?.[0];
  const amount = Number(form.amountBdt);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!method) return;
    setBusy(true); setError('');
    try {
      const order = await api<Saved>('/api/orders', { ...form, amountBdt: amount, method: method.id });
      const next = [order, ...saved].slice(0, 20);
      try { localStorage.setItem(KEY, JSON.stringify(next)); } catch { /* storage blocked */ }
      setSaved(next); setForm({ ...form, reference: '' }); setTab('orders');
    } catch (err) { setError((err as Error).message); }
    setBusy(false);
  }

  const input = (key: keyof typeof form, label: string, extra: object = {}) => (
    <label className="block text-xs text-neutral-400">{label}
      <input className="field mt-1 text-white" required value={form[key]} onChange={(e) => setForm({ ...form, [key]: e.target.value })} {...extra} />
    </label>
  );

  return (
    <main className="mx-auto max-w-lg space-y-4 p-4 pb-12">
      <header className="flex items-center justify-between">
        <h1 className="text-xl font-bold">HYLEX Pay</h1>
        <nav className="flex gap-2">
          <button className="btn-dim" onClick={() => setTab(tab === 'pay' ? 'orders' : 'pay')}>{tab === 'pay' ? `My payments (${saved.length})` : 'New payment'}</button>
          <a className="btn-dim" href="https://www.hylex.shop/">Store</a>
        </nav>
      </header>

      {tab === 'orders' ? (
        <>
          {saved.length === 0 && <p className="card text-sm text-neutral-400">No payments on this device yet.</p>}
          {orders.map((o) => (
            <article key={o.code} className="card space-y-1 text-sm">
              <p className={`font-semibold ${STATUS[o.status][1]}`}>{STATUS[o.status][0]}</p>
              <p>{o.item} · {o.amount_due}</p>
              <p className="break-all font-mono text-xs text-neutral-400">{o.code} · Ref {o.reference}</p>
              {o.admin_note && <p className="text-xs text-neutral-300">{o.admin_note}</p>}
            </article>
          ))}
        </>
      ) : methods === null ? (
        <p className="card text-sm">Loading…</p>
      ) : !method ? (
        <p className="card text-sm text-neutral-300">{error || 'Payments are not available right now.'}</p>
      ) : (
        <form onSubmit={submit} className="space-y-4">
          <section className="card space-y-3">
            {input('item', 'Product name or order number')}
            {input('amountBdt', 'Amount (BDT)', { type: 'number', min: 10, max: 500000, step: 1, inputMode: 'numeric' })}
          </section>
          <section className="card space-y-3">
            <div className="grid grid-cols-2 gap-2">
              {methods.map((m) => (
                <button type="button" key={m.id} aria-pressed={m.id === method.id} onClick={() => setSelected(m.id)}
                  className={`rounded-xl border p-3 text-sm ${m.id === method.id ? 'border-white bg-[#262626]' : 'border-[#2a2a2a]'}`}>{m.name}</button>
              ))}
            </div>
            <p className="text-xs text-neutral-400">Send {amount >= 10 ? <b className="text-white">{amountDue(Math.floor(amount), method.unit, method.rate)}</b> : 'the amount'} to</p>
            <div className="flex gap-2">
              <code className="field break-all">{method.account}</code>
              <button type="button" className="btn-dim" onClick={() => navigator.clipboard?.writeText(method.account)}>Copy</button>
            </div>
          </section>
          <section className="card space-y-3">
            {input('reference', method.ref, { minLength: 6 })}
            {input('name', 'Your name')}
            {input('contact', 'Phone or email', { minLength: 6 })}
            {input('note', 'Note (optional)', { required: false })}
          </section>
          {error && <p role="alert" className="text-sm text-red-400">{error}</p>}
          <button className="btn w-full" disabled={busy}>{busy ? 'Submitting…' : 'Submit for verification'}</button>
        </form>
      )}
    </main>
  );
}
