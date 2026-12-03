/** Screens visited by scripts/ci-screenshots.mjs (kept separate so it can follow UI changes). */
export default ({ waitTab }) => {
  const id = (page, testId) => page.getByTestId(testId).first().click({ timeout: 5000 });
  const esc = (page) => page.keyboard.press('Escape');
  const customTuning = (page) => page.locator('select[aria-label="Tuning"]').first().selectOption('__custom__', { timeout: 5000 });
  const openBand = async (page) => {
    await id(page, 'template-full-band');
    await page.waitForTimeout(600);
  };
  return {
    phone: [
      ['home', async () => {}],
      ['new-project', async (page) => id(page, 'new-empty')],
      ['tracks', async (page) => {
        await esc(page);
        await openBand(page);
      }],
      ['bar-menu', async (page) => id(page, 'bar-menu')],
      ['editor', async (page) => {
        await esc(page);
        await id(page, 'tab-edit');
        await waitTab(page);
      }],
      ['tuning-editor', customTuning],
      ['sound', async (page) => {
        await esc(page);
        await id(page, 'tab-sound');
      }],
      ['mixer', async (page) => id(page, 'tab-mixer')],
      ['more-menu', async (page) => id(page, 'more-menu')],
      ['tempo', async (page) => {
        await esc(page);
        await id(page, 'tempo-button');
      }],
      ['drums-tracks', async (page) => {
        await esc(page);
        await id(page, 'tab-tracks');
        await id(page, 'track-name-Drums');
      }],
      ['drums-editor', async (page) => id(page, 'tab-edit')],
      ['kit-picker', async (page) => id(page, 'tab-sound')],
      ['kit-manager', async (page) => id(page, 'manage-kits')],
      ['add-track', async (page) => {
        await esc(page);
        await id(page, 'tab-tracks');
        await id(page, 'add-track');
      }],
      ['home-with-recent', async (page) => {
        await esc(page);
        await id(page, 'nav-projects');
      }],
    ],
    landscape: [
      ['tracks', openBand],
      ['editor', async (page) => {
        await id(page, 'tab-edit');
        await waitTab(page);
      }],
      ['editor-no-keypad', async (page) => id(page, 'toggle-keypad')],
      ['mixer', async (page) => id(page, 'tab-mixer')],
    ],
    /** A small (360 × 740) phone: the keypad must still fit with ≥ 40 px keys. */
    small: [
      ['home', async () => {}],
      ['tracks', openBand],
      ['editor', async (page) => {
        await id(page, 'tab-edit');
        await waitTab(page);
      }],
      ['mixer', async (page) => id(page, 'tab-mixer')],
    ],
    /** A common 360 × 800 phone in landscape: the keypad must still be two rows. */
    'landscape-small': [
      ['editor', async (page) => {
        await openBand(page);
        await id(page, 'tab-edit');
        await waitTab(page);
      }],
    ],
    desktop: [
      ['home', async () => {}],
      ['studio', async (page) => {
        await openBand(page);
        await waitTab(page);
      }],
      ['tempo', async (page) => id(page, 'tempo-button')],
      ['sound', async (page) => {
        await esc(page);
        await id(page, 'lower-sound');
      }],
      ['mixer', async (page) => id(page, 'lower-mixer')],
      ['drums', async (page) => {
        await id(page, 'track-name-Drums');
        await id(page, 'lower-edit');
      }],
      ['kit-picker', async (page) => id(page, 'lower-sound')],
      ['kit-manager', async (page) => id(page, 'manage-kits')],
      ['export-menu', async (page) => {
        await esc(page);
        await id(page, 'export-menu');
      }],
      ['bar-menu', async (page) => {
        await esc(page);
        await id(page, 'bar-menu');
      }],
      ['add-track', async (page) => {
        await esc(page);
        await id(page, 'add-track');
      }],
      ['shortcuts', async (page) => {
        await esc(page);
        await id(page, 'track-name-Rhythm Guitar L');
        await id(page, 'lower-edit');
        await page.keyboard.press('Shift+Slash');
      }],
      ['editor-maximized', async (page) => {
        await esc(page);
        await id(page, 'toggle-tracks');
      }],
      ['editor-keypad', async (page) => id(page, 'toggle-keypad')],
      ['tuning-editor', customTuning],
      ['home-with-recent', async (page) => {
        await esc(page);
        await id(page, 'toggle-keypad');
        await id(page, 'toggle-tracks');
        await id(page, 'nav-projects');
      }],
    ],
  };
};
