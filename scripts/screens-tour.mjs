/** Screens visited by scripts/ci-screenshots.mjs (kept separate so it can follow UI changes). */
export default ({ waitTab, click }) => {
  const openBand = async (page) => {
    await click(page, 'button', /Full Rock\/Metal Band/);
    await waitTab(page);
  };
  return {
    phone: [
      ['home', async () => {}],
      ['home-scrolled', async (page) => page.mouse.wheel(0, 900)],
      ['studio-tab', openBand],
      ['more-menu', async (page) => click(page, 'button', 'More')],
      ['mixer-sheet', async (page) => {
        await page.keyboard.press('Escape');
        await page.mouse.click(5, 5);
        await page.getByRole('button', { name: /Mixer ·/ }).click();
      }],
      ['fx-sheet', async (page) => {
        await click(page, 'button', /Close Mixer/);
        await click(page, 'button', /^FX$/);
      }],
      ['drums', async (page) => {
        await click(page, 'button', /Close Pedalboard/);
        await page.getByRole('button', { name: /Mixer ·/ }).click();
        await page.getByText('Drums', { exact: true }).first().click();
      }],
      ['kit-manager', async (page) => click(page, 'button', /Manage Kits/)],
      ['add-track', async (page) => {
        await click(page, 'button', /Close kit manager/);
        await page.getByRole('button', { name: /Mixer ·/ }).click();
        await click(page, 'button', /Add Track/);
      }],
      ['home-with-recent', async (page) => {
        await page.keyboard.press('Escape');
        await click(page, 'button', 'Home');
      }],
    ],
    desktop: [
      ['home', async () => {}],
      ['studio-tab', openBand],
      ['drums', async (page) => page.getByText('Drums', { exact: true }).first().click()],
      ['kit-manager', async (page) => click(page, 'button', /Manage Kits/)],
      ['add-track', async (page) => {
        await click(page, 'button', /Close kit manager/);
        await click(page, 'button', /Add Track/);
      }],
      ['home-with-recent', async (page) => {
        await page.keyboard.press('Escape');
        await click(page, 'button', 'Home');
      }],
    ],
  };
};
