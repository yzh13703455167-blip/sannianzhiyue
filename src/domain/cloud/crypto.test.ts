import { describe, expect, it } from 'vitest';
import {
  __clearKeyCache,
  buildRecoveryPack,
  decryptJson,
  deriveContentKey,
  encryptJson,
  formatRecoveryKey,
  generateRecoveryKey,
  isValidRecoveryKey,
  keyCheckFor,
  normalizeRecoveryKey,
  parseRecoveryInput,
  vaultIdFor,
} from './crypto';

const APP = 'realm-vocab-trainer';
const FIXED = 'ABCD-EFGH-JKLM-NPQR-STUV-WXYZ';

describe('恢复密钥', () => {
  it('生成 24 位、分成 6 组', () => {
    const key = generateRecoveryKey();
    expect(key).toMatch(/^([A-Z2-9]{4}-){5}[A-Z2-9]{4}$/);
    expect(normalizeRecoveryKey(key)).toHaveLength(24);
    expect(isValidRecoveryKey(key)).toBe(true);
  });

  it('两次生成不相同', () => {
    expect(generateRecoveryKey()).not.toBe(generateRecoveryKey());
  });

  it('接受小写、空格、横线', () => {
    expect(normalizeRecoveryKey(' abcd efgh jklm npqr stuv wxyz ')).toBe('ABCDEFGHJKLMNPQRSTUVWXYZ');
    expect(normalizeRecoveryKey('ABCD-EFGH-JKLM-NPQR-STUV-WXYZ')).toBe('ABCDEFGHJKLMNPQRSTUVWXYZ');
  });

  it('拒绝长度不对或含 0/1/I/O 的输入', () => {
    expect(normalizeRecoveryKey('ABCD')).toBeNull();
    expect(normalizeRecoveryKey('ABCD-EFGH-JKLM-NPQR-STUV-WXY0')).toBeNull();
    expect(normalizeRecoveryKey('ABCD-EFGH-JKLM-NPQR-STUV-WXYI')).toBeNull();
  });

  it('格式化可逆', () => {
    expect(formatRecoveryKey('ABCDEFGHJKLMNPQRSTUVWXYZ')).toBe(FIXED);
  });
});

describe('vaultId / keyCheck', () => {
  it('同一密钥 + 同一应用 → 稳定结果', async () => {
    const a = await vaultIdFor(FIXED, APP);
    const b = await vaultIdFor(FIXED, APP);
    expect(a).toBe(b);
    expect(a).toHaveLength(40);
  });

  it('换密钥或换应用都不同', async () => {
    const base = await vaultIdFor(FIXED, APP);
    const otherKey = await vaultIdFor('ZZZZ-ZZZZ-ZZZZ-ZZZZ-ZZZZ-ZZZZ', APP);
    const otherApp = await vaultIdFor(FIXED, 'realm-vocab-trainer-test');
    expect(otherKey).not.toBe(base);
    expect(otherApp).not.toBe(base);
  });

  it('keyCheck 与 vaultId 不同源', async () => {
    expect(await keyCheckFor(FIXED, APP)).not.toBe(await vaultIdFor(FIXED, APP));
  });
});

describe('加解密', () => {
  it('往返一致，且密文里看不到明文', async () => {
    __clearKeyCache();
    const vaultId = await vaultIdFor(FIXED, APP);
    const key = await deriveContentKey(FIXED, vaultId);
    const payload = { hello: '学习十词', records: [{ id: 'r1', words: 10 }] };

    const blob = await encryptJson(payload, key);
    expect(blob.ciphertext).not.toContain('学习');
    expect(blob.iv.length).toBeGreaterThan(8);

    const back = await decryptJson(blob, key);
    expect(back).toEqual(payload);
  });

  it('每次加密的 IV 都不同', async () => {
    const vaultId = await vaultIdFor(FIXED, APP);
    const key = await deriveContentKey(FIXED, vaultId);
    const a = await encryptJson({ x: 1 }, key);
    const b = await encryptJson({ x: 1 }, key);
    expect(a.iv).not.toBe(b.iv);
    expect(a.ciphertext).not.toBe(b.ciphertext);
  });

  it('换一把密钥解不开', async () => {
    const vaultId = await vaultIdFor(FIXED, APP);
    const key = await deriveContentKey(FIXED, vaultId);
    const otherVault = await vaultIdFor('ZZZZ-ZZZZ-ZZZZ-ZZZZ-ZZZZ-ZZZZ', APP);
    const otherKey = await deriveContentKey('ZZZZ-ZZZZ-ZZZZ-ZZZZ-ZZZZ-ZZZZ', otherVault);
    const blob = await encryptJson({ secret: 1 }, key);
    await expect(decryptJson(blob, otherKey)).rejects.toThrow(/恢复密钥不匹配/);
  });

  it('大一点的载荷也能压缩往返', async () => {
    const vaultId = await vaultIdFor(FIXED, APP);
    const key = await deriveContentKey(FIXED, vaultId);
    const records = Array.from({ length: 2000 }, (_, i) => ({
      id: `rec-${i}`,
      date: '2026-10-18',
      timestamp: 1_700_000_000_000 + i,
      type: 'learn',
      words: 10,
      exp: 100,
    }));
    const blob = await encryptJson({ records }, key);
    expect(blob.encoding).toBe('gzip');
    const back = (await decryptJson(blob, key)) as { records: unknown[] };
    expect(back.records).toHaveLength(2000);
  });
});

describe('恢复包', () => {
  it('拼装后能解析出地址与密钥', () => {
    const pack = buildRecoveryPack('https://demo.supabase.co', FIXED);
    expect(pack.startsWith('RC1|https://demo.supabase.co|')).toBe(true);
    const parsed = parseRecoveryInput(pack);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.value.url).toBe('https://demo.supabase.co');
      expect(parsed.value.recoveryKey).toBe('ABCDEFGHJKLMNPQRSTUVWXYZ');
    }
  });

  it('只给密钥也能解析', () => {
    const parsed = parseRecoveryInput(` ${FIXED} `);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) expect(parsed.value.url).toBeUndefined();
  });

  it('乱填会拒绝', () => {
    expect(parseRecoveryInput('').ok).toBe(false);
    expect(parseRecoveryInput('hello world').ok).toBe(false);
    expect(parseRecoveryInput('RC1|https://x.supabase.co|BADKEY').ok).toBe(false);
  });
});
