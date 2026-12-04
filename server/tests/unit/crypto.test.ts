import {
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
  statSync,
  truncateSync,
  appendFileSync,
} from 'node:fs';
import { randomBytes } from 'node:crypto';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { IntegrityError, open, seal } from '../../src/crypto/aesGcm';
import {
  createKeyRing,
  generateDek,
  unwrapForFile,
  unwrapKey,
  wrapKey,
  UnknownKeyVersionError,
} from '../../src/crypto/envelope';
import {
  chunkCount,
  chunkNonce,
  decryptChunks,
  encryptToFile,
  expectedEncryptedSize,
  newBaseIv,
  verifyFile,
} from '../../src/crypto/fileCipher';
import { CRYPTO } from '../../src/config/constants';

const key = () => randomBytes(32);
const aad = Buffer.from('file:abc');

describe('aesGcm seal/open', () => {
  it('rejects an IV that is not 12 bytes', () => {
    expect(() => seal(Buffer.from('x'), key(), aad, Buffer.alloc(16))).toThrow(/12 bytes/);
  });

  it.each([0, 1, 1024 * 1024])('round-trips %d bytes', (n) => {
    const k = key();
    const plain = randomBytes(n);
    const sealed = seal(plain, k, aad);
    expect(sealed.iv).toHaveLength(12);
    expect(sealed.tag).toHaveLength(16);
    expect(open(sealed, k, aad).equals(plain)).toBe(true);
  });

  it('fails with a wrong key, wrong AAD, or a changed IV, ciphertext or tag', () => {
    const k = key();
    const sealed = seal(Buffer.from('top secret exam results'), k, aad);
    const flip = (b: Buffer, i = 0) => {
      const c = Buffer.from(b);
      c[i] = (c[i] ?? 0) ^ 0x01;
      return c;
    };
    expect(() => open(sealed, key(), aad)).toThrow(IntegrityError);
    expect(() => open(sealed, k, Buffer.from('file:other'))).toThrow(IntegrityError);
    expect(() => open({ ...sealed, iv: flip(sealed.iv) }, k, aad)).toThrow(IntegrityError);
    expect(() => open({ ...sealed, ciphertext: flip(sealed.ciphertext, 3) }, k, aad)).toThrow(
      IntegrityError,
    );
    expect(() => open({ ...sealed, tag: flip(sealed.tag) }, k, aad)).toThrow(IntegrityError);
    expect(() => open({ ...sealed, tag: sealed.tag.subarray(0, 12) }, k, aad)).toThrow(
      IntegrityError,
    );
  });

  it('T21: 10,000 encryptions produce 10,000 unique IVs; decryption with the wrong AAD fails', () => {
    const k = key();
    const ivs = new Set<string>();
    let last = seal(Buffer.from('x'), k, aad);
    for (let i = 0; i < 10_000; i += 1) {
      last = seal(Buffer.from('x'), k, aad);
      ivs.add(last.iv.toString('hex'));
    }
    expect(ivs.size).toBe(10_000);
    expect(() => open(last, k, Buffer.from('file:wrong'))).toThrow(IntegrityError);
  });

  it('rejects keys that are not 32 bytes', () => {
    expect(() => seal(Buffer.from('x'), randomBytes(16), aad)).toThrow(/32 bytes/);
  });
});

describe('envelope key wrapping', () => {
  it('wraps and unwraps a DEK; the wrapped key is useless for another file id or KEK', () => {
    const kek = key();
    const dek = generateDek();
    const wrapped = wrapKey(dek, kek, 'file-1');
    expect(wrapped.wrappedKey.equals(dek)).toBe(false);
    expect(unwrapKey(wrapped, kek, 'file-1').equals(dek)).toBe(true);
    expect(() => unwrapKey(wrapped, kek, 'file-2')).toThrow(IntegrityError);
    expect(() => unwrapKey(wrapped, key(), 'file-1')).toThrow(IntegrityError);
  });

  it('selects the KEK by key version and refuses unknown versions', () => {
    const v1 = key();
    const v2 = key();
    const dek = generateDek();
    const ring = createKeyRing({ version: 2, key: v2 }, v1);
    const old = { ...wrapKey(dek, v1, 'f'), keyVersion: 1, id: 'f' };
    expect(unwrapForFile(old, ring).equals(dek)).toBe(true);
    expect(() => unwrapForFile({ ...old, keyVersion: 7 }, ring)).toThrow(UnknownKeyVersionError);
  });
});

describe('chunked file cipher', () => {
  let dir: string;
  beforeAll(() => {
    dir = mkdtempSync(path.join(tmpdir(), 'sfs-crypto-'));
  });
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  const chunkSize = CRYPTO.chunkBytes;
  async function roundTrip(size: number) {
    const plain = randomBytes(size);
    const p = path.join(dir, `${randomBytes(4).toString('hex')}.enc`);
    const params = { dek: generateDek(), baseIv: newBaseIv(), fileId: 'f1', chunkSize };
    const { encryptedSize, finalTag } = await encryptToFile(plain, p, params);
    expect(encryptedSize).toBe(expectedEncryptedSize(size, chunkSize));
    expect(statSync(p).size).toBe(encryptedSize);
    const parts: Buffer[] = [];
    for await (const c of decryptChunks(p, { ...params, size, finalTag })) parts.push(c);
    return { plain, out: Buffer.concat(parts), path: p, params: { ...params, size, finalTag } };
  }

  it.each([
    ['empty', 0],
    ['1 byte', 1],
    ['exactly one chunk', chunkSize],
    ['1 MB', 1024 * 1024],
    ['50 MB', 50 * 1024 * 1024],
  ])('round-trips %s', async (_label, size) => {
    const { plain, out } = await roundTrip(size);
    expect(out.equals(plain)).toBe(true);
  });

  it('stores ciphertext that differs from the plaintext and between two encryptions', async () => {
    const plain = Buffer.from('%PDF-1.4 exam results '.repeat(100));
    const a = path.join(dir, 'a.enc');
    const b = path.join(dir, 'b.enc');
    await encryptToFile(plain, a, {
      dek: generateDek(),
      baseIv: newBaseIv(),
      fileId: 'f',
      chunkSize,
    });
    await encryptToFile(plain, b, {
      dek: generateDek(),
      baseIv: newBaseIv(),
      fileId: 'f',
      chunkSize,
    });
    const ca = readFileSync(a);
    expect(ca.includes(Buffer.from('%PDF'))).toBe(false);
    expect(ca.equals(readFileSync(b))).toBe(false);
  });

  it('derives a distinct nonce for every chunk', () => {
    const base = newBaseIv();
    const set = new Set(
      Array.from({ length: 2000 }, (_, i) => chunkNonce(base, i).toString('hex')),
    );
    expect(set.size).toBe(2000);
  });

  it('detects a flipped byte in any chunk, truncation, extension and a wrong file id', async () => {
    const size = chunkSize * 2 + 100;
    const { path: p, params } = await roundTrip(size);
    const original = readFileSync(p);
    expect(chunkCount(size, chunkSize)).toBe(3);

    for (const offset of [0, chunkSize + 20, original.length - 1]) {
      const tampered = Buffer.from(original);
      tampered[offset] = (tampered[offset] ?? 0) ^ 0xff;
      writeFileSync(p, tampered);
      await expect(verifyFile(p, params)).rejects.toThrow(IntegrityError);
    }
    writeFileSync(p, original);
    await expect(verifyFile(p, params)).resolves.toBeUndefined();

    truncateSync(p, original.length - 16);
    await expect(verifyFile(p, params)).rejects.toThrow(IntegrityError);
    writeFileSync(p, original);
    appendFileSync(p, Buffer.alloc(16));
    await expect(verifyFile(p, params)).rejects.toThrow(IntegrityError);
    writeFileSync(p, original);

    await expect(verifyFile(p, { ...params, fileId: 'another-file' })).rejects.toThrow(
      IntegrityError,
    );
    await expect(verifyFile(p, { ...params, dek: generateDek() })).rejects.toThrow(IntegrityError);
  });

  it('detects swapped chunks', async () => {
    const size = chunkSize * 2;
    const { path: p, params } = await roundTrip(size);
    const buf = readFileSync(p);
    const block = chunkSize + 16;
    const swapped = Buffer.concat([buf.subarray(block, 2 * block), buf.subarray(0, block)]);
    writeFileSync(p, swapped);
    await expect(verifyFile(p, params)).rejects.toThrow(IntegrityError);
  });
});
