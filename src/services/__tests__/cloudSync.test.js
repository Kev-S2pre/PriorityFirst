import { describe, it, expect, vi, beforeEach } from 'vitest';

const calls = [];
let failNext = false;

vi.mock('../supabaseClient', () => ({
  isSupabaseConfigured: true,
  supabase: {
    from: (table) => ({
      upsert: async (rows) => { calls.push({ table, op: 'upsert', rows }); return { error: failNext ? new Error('network') : null }; },
      delete: () => ({ eq: () => ({ in: async (_c, ids) => { calls.push({ table, op: 'delete', ids }); return { error: failNext ? new Error('network') : null }; } }) })
    })
  }
}));

const { cloudSync } = await import('../cloudSync.js');

const task = (id, title = 't') => ({
  id, title, description: '', category: 'other activities', deadlineDate: '2026-12-10', deadlineTime: '10:00',
  difficulty: 3, estimatedHours: 1, importance: 'Medium', status: 'pending', createdAt: '2026-12-01T00:00:00.000Z'
});

beforeEach(() => { calls.length = 0; failNext = false; cloudSync.forget('u1'); });

describe('cloudSync.pushTasks', () => {
  it('uploads only changed tasks and tags each row with the owner', async () => {
    cloudSync.markSynced('u1', [task('a'), task('b')]);
    await cloudSync.pushTasks('u1', [task('a'), task('b', 'edited')]);
    expect(calls).toHaveLength(1);
    expect(calls[0].rows.map(r => r.id)).toEqual(['b']);
    expect(calls[0].rows[0].user_id).toBe('u1');
  });

  it('deletes tasks removed locally', async () => {
    cloudSync.markSynced('u1', [task('a'), task('b')]);
    await cloudSync.pushTasks('u1', [task('a')]);
    expect(calls).toEqual([{ table: 'tasks', op: 'delete', ids: ['b'] }]);
  });

  it('does not mark a failed save as synced, so it is retried in full', async () => {
    cloudSync.markSynced('u1', [task('a')]);
    failNext = true;
    await expect(cloudSync.pushTasks('u1', [task('a', 'changed')])).rejects.toThrow();
    failNext = false;
    calls.length = 0;
    await cloudSync.pushTasks('u1', [task('a', 'changed')]);
    expect(calls[0].rows.map(r => r.id)).toEqual(['a']);
  });

  it('knownIds reports tasks last known to be in the cloud', () => {
    cloudSync.markSynced('u1', [task('a'), task('b')]);
    expect([...cloudSync.knownIds('u1')].sort()).toEqual(['a', 'b']);
  });
});
