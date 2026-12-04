import { expect, fileRow, openAs, samplePdf, test, uploadVia } from '../fixtures';

test('E2 Alice uploads a PDF and it appears encrypted in My Files', async ({ browser }) => {
  const alice = await openAs(browser, 'alice', '/files');
  const file = samplePdf(`E2-Report-${Date.now()}.pdf`);
  await uploadVia(alice, file);
  const row = fileRow(alice, file.name);
  await expect(row).toBeVisible();
  await expect(row.getByText('AES-256-GCM')).toBeVisible();
  await expect(row).toContainText('Only you');
});

test('E8 a forbidden file type gets a friendly error', async ({ browser }) => {
  const alice = await openAs(browser, 'alice', '/files');
  // A Windows executable renamed to .pdf: the server checks the real bytes, not the name.
  const exe = Buffer.alloc(512);
  exe.write('MZ', 0, 'latin1');
  exe.writeUInt32LE(128, 0x3c);
  exe.write('PE\0\0', 128, 'latin1');
  const name = `Invoice-${Date.now()}.pdf`;
  await alice
    .getByTestId('file-input')
    .setInputFiles({ name, mimeType: 'application/pdf', buffer: exe });
  const row = alice.getByTestId('upload-row').filter({ hasText: name });
  await expect(row).toContainText(/isn.t allowed|not allowed|doesn.t match|not a real/i, {
    timeout: 15_000,
  });
  await expect(alice.getByText(`Couldn’t upload ${name}`)).toBeVisible();
  await expect(fileRow(alice, name)).toHaveCount(0);

  const script = `Setup-${Date.now()}.exe`;
  await alice
    .getByTestId('file-input')
    .setInputFiles({ name: script, mimeType: 'application/octet-stream', buffer: exe });
  await expect(alice.getByTestId('upload-row').filter({ hasText: script })).toContainText(
    /isn.t allowed|not allowed|can.t be uploaded|type/i,
    { timeout: 15_000 },
  );
});
