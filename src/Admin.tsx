import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { api } from './api.ts';

type Tab = 'orders' | 'methods' | 'activity';

export default function Admin() {
  const [authed, setAuthed] = useState<boolean | null>(null);
  const [password, setPassword] = useState('');
  const [tab, setTab] = useState<Tab>('orders');
  const [stats, setStats] = useState<any>(null);
  const [rows, setRows] = useState<any[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [filter, setFilter] = useState({ status: 'pending', q: '', page: 1 });
  const [message, setMessage] = useState('');

  const fail = useCallback((e: any) => { if (e.status === 401) setAuthed(false); else setMessage(e.message); }, []);
  const refresh = useCallback(async () => {
    try {
      setStats(await api('/api/admin/stats'));
      setAuthed(true);
      if (tab === 'orders') {
        const data = await api(`/api/admin/orders?${new URLSearchParams({ ...filter, page: String(filter.page) })}`);
        setRows(data.orders); setHasMore(data.hasMore);
      } else setRows(await api(`/api/admin/${tab === 'methods' ? 'methods' : 'audit'}`));
    } catch (e) { fail(e); }
  }, [tab, filter, fail]);
  useEffect(() => { refresh(); }, [refresh]);

  const show = (next: Tab) => { setRows([]); setMessage(''); setTab(next); };

  async function login(e: FormEvent) {
    e.preventDefault();
    try { await api('/api/admin/login', { password }); setPassword(''); setMessage(''); await refresh(); }
    catch (err) { setMessage((err as Error).message); }
  }
  async function review(order: any, status: 'approved' | 'rejected') {
    const note = window.prompt(`${status === 'approved' ? 'Approve' : 'Reject'} ${order.code}? Check that ${order.amount_due} arrived and that the price matches the order.\n\nNote to customer (optional):`, '');
    if (note === null) return;
    try { await api(`/api/admin/orders/${order.id}/review`, { status, note }); setMessage(`${order.code} ${status}.`); } catch (e) { fail(e); }
    refresh();
  }
  async function saveMethod(m: any) {
    try { await api(`/api/admin/methods/${m.id}`, m, 'PUT'); setMessage(`${m.name} saved.`); } catch (e) { fail(e); }
  }
  const edit = (id: string, patch: object) => setRows((list) => list.map((r) => (r.id === id ? { ...r, ...patch } : r)));

  if (authed !== true) {
    return (
      <form onSubmit={login} className="card mx-auto mt-20 w-[min(92vw,22rem)] space-y-3">
        <h1 className="text-lg font-bold">HYLEX Admin</h1>
        <input className="field" type="password" autoComplete="current-password" placeholder="Admin password" required value={password} onChange={(e) => setPassword(e.target.value)} />
        <button className="btn w-full">Log in</button>
        {message && <p role="alert" className="text-sm text-red-400">{message}</p>}
      </form>
    );
  }

  return (
    <main className="mx-auto max-w-5xl space-y-4 p-4">
      <header className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-xl font-bold">HYLEX Admin</h1>
        <nav className="flex flex-wrap gap-2">
          {(['orders', 'methods', 'activity'] as Tab[]).map((t) => (
            <button key={t} className={`btn-dim capitalize ${tab === t ? 'border-white' : ''}`} onClick={() => show(t)}>{t === 'methods' ? 'Payment methods' : t}</button>
          ))}
          <button className="btn-dim" onClick={async () => { await api('/api/admin/logout', {}).catch(() => {}); setAuthed(false); }}>Log out</button>
        </nav>
      </header>
      {stats && (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {[['Pending', stats.pending], ['Approved', stats.approved], ['Rejected', stats.rejected], ['Approved total', `৳${stats.revenue.toLocaleString('en-US')}`]].map(([label, value]) => (
            <div key={label} className="card"><p className="text-xs text-neutral-400">{label}</p><p className="text-2xl font-bold">{value}</p></div>
          ))}
        </div>
      )}
      {message && <p role="status" className="text-sm text-amber-300">{message}</p>}

      {tab === 'orders' && (
        <>
          <div className="flex gap-2">
            <select aria-label="Status" className="field !w-auto" value={filter.status} onChange={(e) => setFilter({ ...filter, status: e.target.value, page: 1 })}>
              <option value="pending">Pending</option><option value="approved">Approved</option><option value="rejected">Rejected</option><option value="">All</option>
            </select>
            <input className="field" placeholder="Search order, name, phone, TrxID" value={filter.q} onChange={(e) => setFilter({ ...filter, q: e.target.value, page: 1 })} />
            <button className="btn-dim" onClick={refresh}>Refresh</button>
          </div>
          {rows.length === 0 && <p className="card text-sm text-neutral-400">No orders here.</p>}
          {rows.map((o) => (
            <article key={o.id} className="card flex flex-wrap justify-between gap-3 text-sm">
              <div className="min-w-0 space-y-1">
                <p className="font-semibold">{o.item} · {o.amount_due} <span className="text-neutral-400">(৳{o.amount_bdt})</span></p>
                <p className="break-all">{o.method} · TrxID <b className="font-mono">{o.reference}</b></p>
                <p className="break-all text-neutral-400">{o.customer_name} · {o.contact} · sent to {o.account}</p>
                <p className="text-xs text-neutral-500">{o.code} · {new Date(o.created_at).toLocaleString()} {o.note && `· ${o.note}`} {o.admin_note && `· Admin: ${o.admin_note}`}</p>
              </div>
              {o.status === 'pending'
                ? <div className="flex items-start gap-2"><button className="btn" onClick={() => review(o, 'approved')}>Approve</button><button className="btn-dim" onClick={() => review(o, 'rejected')}>Reject</button></div>
                : <p className={o.status === 'approved' ? 'text-green-400' : 'text-red-400'}>{o.status}</p>}
            </article>
          ))}
          <div className="flex gap-2">
            <button className="btn-dim disabled:opacity-40" disabled={filter.page === 1} onClick={() => setFilter({ ...filter, page: filter.page - 1 })}>Previous</button>
            <button className="btn-dim disabled:opacity-40" disabled={!hasMore} onClick={() => setFilter({ ...filter, page: filter.page + 1 })}>Next</button>
          </div>
        </>
      )}

      {tab === 'methods' && rows.map((m) => (
        <article key={m.id} className="card flex flex-wrap items-end gap-3 text-sm">
          <p className="w-32 font-semibold">{m.name}</p>
          <label className="min-w-48 flex-1 text-xs text-neutral-400">Your number / ID / wallet address
            <input className="field mt-1 text-white" value={m.account ?? ''} onChange={(e) => edit(m.id, { account: e.target.value })} />
          </label>
          {m.unit !== 'BDT' && <label className="w-32 text-xs text-neutral-400">BDT per 1 {m.unit}
            <input className="field mt-1 text-white" type="number" value={m.rate ?? ''} onChange={(e) => edit(m.id, { rate: Number(e.target.value) })} />
          </label>}
          <label className="flex items-center gap-2 py-3"><input type="checkbox" checked={!!m.enabled} onChange={(e) => edit(m.id, { enabled: e.target.checked })} />Enabled</label>
          <button className="btn" onClick={() => saveMethod(m)}>Save</button>
        </article>
      ))}

      {tab === 'activity' && (
        <div className="card space-y-2 text-xs">
          {rows.map((a) => <p key={a.id} className="break-all"><span className="text-neutral-500">{new Date(a.created_at).toLocaleString()}</span> · <b>{a.action}</b> {a.detail} <span className="text-neutral-500">{a.ip}</span></p>)}
        </div>
      )}
    </main>
  );
}
