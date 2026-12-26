import crypto from 'node:crypto';
import express, { type Request, type Response, type NextFunction } from 'express';
import { rateLimit } from 'express-rate-limit';
import helmet from 'helmet';
import type { Db } from './db.ts';
import { METHODS, amountDue } from './methods.ts';

const SESSION_HOURS = 12;
const sha256 = (v: string) => crypto.createHash('sha256').update(v).digest('hex');
const safeEqual = (a: string, b: string) => crypto.timingSafeEqual(Buffer.from(sha256(a)), Buffer.from(sha256(b)));

function text(value: unknown, min: number, max: number, label: string): string {
  const s = typeof value === 'string' ? value.trim() : '';
  if (s.length < min || s.length > max) throw new HttpError(400, `${label} must be ${min}-${max} characters.`);
  return s;
}
class HttpError extends Error {
  constructor(public status: number, message: string) { super(message); }
}
const readCookie = (req: Request, name: string) =>
  req.headers.cookie?.split(';').map((c) => c.trim()).find((c) => c.startsWith(`${name}=`))?.slice(name.length + 1);

export async function createApp(db: Db, opts: { adminPassword: string; production: boolean }) {
  if (opts.adminPassword.length < 12) throw new Error('ADMIN_PASSWORD must be at least 12 characters.');
  for (const m of METHODS) {
    await db.query('INSERT INTO methods (id, rate) VALUES ($1, $2) ON CONFLICT (id) DO NOTHING', [m.id, m.rate]);
  }

  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1); // one hosting proxy (Render, Railway, Cloud Run)
  if (opts.production) {
    app.use(helmet({ contentSecurityPolicy: { directives: { 'img-src': ["'self'", 'data:'], 'frame-ancestors': ["'none'"] } } }));
  }
  app.use(express.json({ limit: '10kb' }));

  // Block cross-site writes.
  app.use('/api', (req, _res, next) => {
    res_noStore(_res);
    if (req.method === 'GET') return next();
    const origin = req.headers.origin;
    if (origin && new URL(origin).host !== req.headers.host) return next(new HttpError(403, 'Cross-site request blocked.'));
    if (!req.is('application/json')) return next(new HttpError(415, 'JSON required.'));
    next();
  });
  function res_noStore(res: Response) { res.setHeader('Cache-Control', 'no-store'); }

  const limit = (max: number, minutes: number) =>
    rateLimit({ windowMs: minutes * 60_000, limit: max, standardHeaders: true, legacyHeaders: false, message: { error: 'Too many attempts. Try again later.' } });
  const audit = (req: Request, action: string, detail = '') =>
    db.query('INSERT INTO audit (action, detail, ip) VALUES ($1, $2, $3)', [action, detail, req.ip ?? '']);

  app.get('/api/health', async (_req, res) => { await db.query('SELECT 1'); res.json({ ok: true }); });

  const methodRows = async () => {
    const { rows } = await db.query('SELECT * FROM methods');
    return METHODS.map((m) => {
      const row = rows.find((r) => r.id === m.id)!;
      return { ...m, account: row.account as string, enabled: row.enabled as boolean, rate: Number(row.rate) };
    });
  };

  app.get('/api/methods', async (_req, res) => {
    res.json((await methodRows()).filter((m) => m.enabled && m.account));
  });

  app.post('/api/orders', limit(10, 15), async (req, res) => {
    const b = req.body ?? {};
    const method = (await methodRows()).find((m) => m.id === b.method && m.enabled && m.account);
    if (!method) throw new HttpError(400, 'That payment method is not available.');
    const amount = Number(b.amountBdt);
    if (!Number.isInteger(amount) || amount < 10 || amount > 500_000) throw new HttpError(400, 'Amount must be a whole number from 10 to 500000 BDT.');
    const item = text(b.item, 2, 120, 'Product or order number');
    const name = text(b.name, 2, 80, 'Name');
    const contact = text(b.contact, 6, 80, 'Phone or email');
    const note = text(b.note ?? '', 0, 200, 'Note');
    const reference = text(b.reference, 6, 120, method.ref);
    if (!/^[A-Za-z0-9_-]+$/.test(reference)) throw new HttpError(400, `${method.ref} may only contain letters, numbers, - and _.`);

    const code = `HX-${crypto.randomBytes(5).toString('hex').toUpperCase()}`;
    const token = crypto.randomBytes(24).toString('base64url');
    try {
      await db.query(
        `INSERT INTO orders (code, token_hash, item, customer_name, contact, note, method, account, amount_bdt, amount_due, reference)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
        [code, sha256(token), item, name, contact, note, method.id, method.account, amount, amountDue(amount, method.unit, method.rate), reference],
      );
    } catch (e: any) {
      if (e.code === '23505') throw new HttpError(409, 'This transaction ID has already been submitted.');
      throw e;
    }
    res.status(201).json({ code, token });
  });

  // Customers can only read an order with its secret token.
  app.post('/api/orders/status', limit(120, 15), async (req, res) => {
    const { rows } = await db.query(
      `SELECT code, item, method, amount_bdt, amount_due, reference, status, admin_note, created_at
       FROM orders WHERE code = $1 AND token_hash = $2`,
      [String(req.body?.code), sha256(String(req.body?.token))],
    );
    if (!rows[0]) throw new HttpError(404, 'Order not found.');
    res.json(rows[0]);
  });

  const cookieOptions = { httpOnly: true, secure: opts.production, sameSite: 'strict' as const, path: '/api/admin' };

  app.post('/api/admin/login', limit(5, 15), async (req, res) => {
    if (!safeEqual(String(req.body?.password ?? ''), opts.adminPassword)) {
      await audit(req, 'login_failed');
      throw new HttpError(401, 'Wrong password.');
    }
    const token = crypto.randomBytes(32).toString('base64url');
    await db.query('DELETE FROM sessions WHERE expires_at < now()');
    await db.query(`INSERT INTO sessions VALUES ($1, now() + interval '${SESSION_HOURS} hours')`, [sha256(token)]);
    await audit(req, 'login');
    res.cookie('hx_admin', token, { ...cookieOptions, maxAge: SESSION_HOURS * 3_600_000 });
    res.json({ ok: true });
  });

  const admin = express.Router();
  admin.use(async (req: Request, _res: Response, next: NextFunction) => {
    const token = readCookie(req, 'hx_admin');
    const found = token && (await db.query('SELECT 1 FROM sessions WHERE token_hash = $1 AND expires_at > now()', [sha256(token)])).rows[0];
    next(found ? undefined : new HttpError(401, 'Please log in.'));
  });

  admin.post('/logout', async (req, res) => {
    await db.query('DELETE FROM sessions WHERE token_hash = $1', [sha256(readCookie(req, 'hx_admin')!)]);
    res.clearCookie('hx_admin', cookieOptions);
    res.json({ ok: true });
  });

  admin.get('/stats', async (_req, res) => {
    const { rows } = await db.query(
      `SELECT count(*) FILTER (WHERE status='pending')::int AS pending,
              count(*) FILTER (WHERE status='approved')::int AS approved,
              count(*) FILTER (WHERE status='rejected')::int AS rejected,
              COALESCE(sum(amount_bdt) FILTER (WHERE status='approved'),0)::int AS revenue
       FROM orders`,
    );
    res.json(rows[0]);
  });

  admin.get('/orders', async (req, res) => {
    const status = String(req.query.status ?? '');
    const q = String(req.query.q ?? '').slice(0, 80);
    const page = Math.max(1, Math.floor(Number(req.query.page)) || 1);
    const { rows } = await db.query(
      `SELECT id, code, item, customer_name, contact, note, method, account, amount_bdt, amount_due, reference, status, admin_note, created_at
       FROM orders
       WHERE ($1 = '' OR status = $1)
         AND ($2 = '' OR strpos(lower(code || ' ' || item || ' ' || customer_name || ' ' || contact || ' ' || reference), lower($2)) > 0)
       ORDER BY id DESC LIMIT 26 OFFSET $3`,
      [status, q, (page - 1) * 25],
    );
    res.json({ orders: rows.slice(0, 25), hasMore: rows.length > 25 });
  });

  admin.post('/orders/:id/review', async (req, res) => {
    const status = req.body?.status;
    if (status !== 'approved' && status !== 'rejected') throw new HttpError(400, 'Invalid status.');
    const note = text(req.body?.note ?? '', 0, 200, 'Note');
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id < 1) throw new HttpError(400, 'Invalid order.');
    const { rows } = await db.query(
      `UPDATE orders SET status=$1, admin_note=$2, reviewed_at=now() WHERE id=$3 AND status='pending' RETURNING code`,
      [status, note, id],
    );
    if (!rows[0]) throw new HttpError(409, 'This order was already reviewed.');
    await audit(req, status, rows[0].code);
    res.json({ ok: true });
  });

  admin.get('/methods', async (_req, res) => res.json(await methodRows()));

  admin.put('/methods/:id', async (req, res) => {
    const method = METHODS.find((m) => m.id === req.params.id);
    if (!method) throw new HttpError(404, 'Unknown method.');
    const account = text(req.body?.account ?? '', 0, 120, 'Account');
    const enabled = req.body?.enabled === true;
    const rate = method.unit === 'BDT' ? 1 : Number(req.body?.rate);
    if (!(rate > 0) || !Number.isFinite(rate)) throw new HttpError(400, 'Rate must be a positive number.');
    if (enabled && !account) throw new HttpError(400, 'Add the account before enabling.');
    await db.query('UPDATE methods SET account=$1, enabled=$2, rate=$3 WHERE id=$4', [account, enabled, rate, method.id]);
    await audit(req, 'method_updated', `${method.id} account=${account} enabled=${enabled} rate=${rate}`);
    res.json({ ok: true });
  });

  admin.get('/audit', async (_req, res) => {
    res.json((await db.query('SELECT * FROM audit ORDER BY id DESC LIMIT 100')).rows);
  });

  app.use('/api/admin', admin);
  app.use('/api', (_req, _res, next) => next(new HttpError(404, 'Not found.')));
  app.use((err: any, _req: Request, res: Response, _next: NextFunction) => {
    const status = err instanceof HttpError ? err.status : err.status ?? 500;
    if (status === 500) console.error(err);
    res.status(status).json({ error: status === 500 ? 'Something went wrong.' : err.message });
  });
  return app;
}
