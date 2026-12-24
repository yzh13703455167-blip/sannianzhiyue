import { describe, expect, it } from 'vitest';
import { SETUP_SQL } from './schema';

describe('建表脚本', () => {
  it('包含表与两个 RPC', () => {
    expect(SETUP_SQL).toContain('create table if not exists public.vocab_saves');
    expect(SETUP_SQL).toContain('public.sync_pull');
    expect(SETUP_SQL).toContain('public.sync_push');
  });

  it('默认锁死表权限，只开放函数', () => {
    expect(SETUP_SQL).toContain('enable row level security');
    expect(SETUP_SQL).toContain('revoke all on table public.vocab_saves from anon');
    expect(SETUP_SQL).toContain('grant execute on function public.sync_pull');
  });

  it('带乐观锁与密钥校验', () => {
    expect(SETUP_SQL).toContain('p_base_revision <> cur.revision');
    expect(SETUP_SQL).toContain("'conflict'");
    expect(SETUP_SQL).toContain('cur.key_check <> p_key_check');
  });
});
