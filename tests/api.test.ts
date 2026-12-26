import test from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../server/db.ts';
import { createApp } from '../server/app.ts';

test('order, approval and access rules', async () => {
  const db = await openDb();
  const server = (await createApp(db, { adminPassword: 'test-password-123', production: false })).listen(0);
  const base = `http://127.0.0.1:${(server.address() as any).port}`;
  let cookie = '';
  const call = async (path: string, body?: unknown, method = body ? 'POST' : 'GET', headers: Record<string, string> = {}) => {
    const res = await fetch(base + path, { method, body: body ? JSON.stringify(body) : undefined, headers: { 'Content-Type': 'application/json', cookie, ...headers } });
    return { status: res.status, body: await res.json(), res };
  };

  assert.deepEqual((await call('/api/methods')).body, []);
  assert.equal((await call('/api/admin/orders')).status, 401);
  assert.equal((await call('/api/admin/login', { password: 'wrong' })).status, 401);
  const login = await call('/api/admin/login', { password: 'test-password-123' });
  const set = login.res.headers.get('set-cookie')!;
  assert.match(set, /HttpOnly/); assert.match(set, /SameSite=Strict/);
  cookie = set.split(';')[0];

  assert.equal((await call('/api/admin/methods/bkash', { account: '', enabled: true }, 'PUT')).status, 400);
  assert.equal((await call('/api/admin/methods/bkash', { account: '01XXXXXXXXX', enabled: true }, 'PUT')).status, 200);

  const order = { method: 'bkash', amountBdt: 500, item: 'Test item', name: 'Test User', contact: '01700000000', reference: 'ABC12345' };
  assert.equal((await call('/api/orders', { ...order, amountBdt: -5 })).status, 400);
  const made = await call('/api/orders', { ...order, status: 'approved' });
  assert.equal(made.status, 201);
  assert.equal((await call('/api/orders', { ...order, reference: 'abc12345' })).status, 409);
  assert.equal((await call('/api/orders/status', made.body)).body.status, 'pending');
  assert.equal((await call('/api/orders/status', { code: made.body.code, token: 'x' })).status, 404);

  const list = await call('/api/admin/orders?status=pending&q=abc123');
  const id = list.body.orders[0].id;
  assert.equal((await call(`/api/admin/orders/${id}/review`, { status: 'approved' }, 'POST', { origin: 'https://evil.example' })).status, 403);
  assert.equal((await call(`/api/admin/orders/${id}/review`, { status: 'approved', note: 'ok' })).status, 200);
  assert.equal((await call(`/api/admin/orders/${id}/review`, { status: 'rejected' })).status, 409);
  assert.equal((await call('/api/admin/stats')).body.revenue, 500);
  await call('/api/admin/logout', {});
  assert.equal((await call('/api/admin/stats')).status, 401);
  server.close(); await db.close();
});
