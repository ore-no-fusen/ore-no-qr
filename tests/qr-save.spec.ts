import { test, expect } from '@playwright/test';

test('only exports the current QR after editing or clearing its URL', async ({ page }) => {
  await page.addInitScript(() => {
    const probe = { saved: '', pickerCalls: 0 };
    Object.assign(window, { qrSaveProbe: probe });
    Object.defineProperty(window, 'showSaveFilePicker', {
      configurable: true,
      value: async () => {
        probe.pickerCalls++;
        return {
          createWritable: async () => ({
            write: (blob: Blob) => new Promise<void>((resolve, reject) => {
              const reader = new FileReader();
              reader.onload = () => {
                probe.saved = String(reader.result);
                resolve();
              };
              reader.onerror = reject;
              reader.readAsDataURL(blob);
            }),
            close: async () => {},
          }),
        };
      },
    });
  });
  await page.goto('/');
  const input = page.getByPlaceholder('URLを入力してください');
  const save = page.getByRole('button', { name: /QRコードを保存する|QRコードを作成中/ });
  const a = 'https://example.com/a';
  const b = 'https://example.com/b';
  const c = 'https://example.com/c';

  // Capture the real exported canvas only when the UI would accept an immediate click.
  // Wait one frame for React to commit, well before the existing 500 ms generation delay.
  const typeAndTryImmediateSave = (value: string) => input.evaluate(async (el, url) => {
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
    set.call(el, url);
    el.dispatchEvent(new Event('input', { bubbles: true }));
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
    const button = el.closest('.glass-panel')!.querySelector('button.premium-button') as HTMLButtonElement;
    const disabled = button.disabled;
    button.click();
    return disabled;
  }, value);
  const state = () => page.evaluate(() => (window as unknown as { qrSaveProbe: { saved: string; pickerCalls: number } }).qrSaveProbe);

  await expect(save).toBeDisabled();
  expect(await typeAndTryImmediateSave(a)).toBe(true);
  await expect(save).toBeEnabled();
  await save.click();
  await expect.poll(async () => (await state()).pickerCalls).toBe(1);
  await expect.poll(async () => (await state()).saved).toMatch(/^data:image\/png;base64,/);
  const firstPng = (await state()).saved;

  expect(await typeAndTryImmediateSave(b)).toBe(true);
  expect(await typeAndTryImmediateSave(c)).toBe(true);
  await expect(save).toBeEnabled();
  expect((await state()).pickerCalls).toBe(1);
  await save.click();
  await expect.poll(async () => (await state()).pickerCalls).toBe(2);
  await expect.poll(async () => (await state()).saved).not.toBe(firstPng);
  await expect.poll(async () => (await state()).saved).toMatch(/^data:image\/png;base64,/);

  await test.info().attach('exported-qr-a', {
    body: Buffer.from(firstPng.split(',')[1], 'base64'), contentType: 'image/png',
  });
  await test.info().attach('exported-qr-c', {
    body: Buffer.from((await state()).saved.split(',')[1], 'base64'), contentType: 'image/png',
  });

  expect(await typeAndTryImmediateSave('')).toBe(true);
  expect((await state()).pickerCalls).toBe(2);
});
