/** Screens visited by scripts/ci-screenshots.mjs (kept separate so it can follow UI changes). */
export default ({ waitTab }) => {
  const id = (page, testId) => page.getByTestId(testId).first().click({ timeout: 5000 });
  const esc = (page) => page.keyboard.press('Escape');
  const customTuning = (page) => page.locator('select[aria-label="Tuning"]').first().selectOption('__custom__', { timeout: 5000 });
  const openBand = async (page) => {
    await id(page, 'template-full-band');
    await page.waitForTimeout(600);
  };
  /** Phone: open a track in the editor through the Tracks tab. */
  const phoneTrack = async (page, name, tab = 'tab-edit') => {
    await esc(page);
    await id(page, 'tab-tracks');
    await id(page, `track-name-${name}`);
    await id(page, tab);
  };
  /** The same set of screens in one theme on the phone (the More menu holds the theme switcher). */
  const phoneThemed = (theme) => [
    [`${theme}-more`, async (page) => {
      await esc(page);
      await id(page, 'more-menu');
      await id(page, `theme-${theme}`);
    }],
    [`${theme}-tracks`, async (page) => {
      await esc(page);
      await id(page, 'tab-tracks');
    }],
    [`${theme}-editor`, async (page) => phoneTrack(page, 'Rhythm Guitar L')],
    [`${theme}-drums`, async (page) => phoneTrack(page, 'Drums')],
    [`${theme}-sound`, async (page) => phoneTrack(page, 'Rhythm Guitar L', 'tab-sound')],
    [`${theme}-mixer`, async (page) => id(page, 'tab-mixer')],
    [`${theme}-home`, async (page) => id(page, 'nav-projects')],
    [`${theme}-studio`, async (page) => id(page, 'continue')],
  ];
  /** Desktop: the studio in one theme (switched from the Settings menu), then the Home screen. */
  const desktopThemed = (theme) => [
    [`${theme}-settings`, async (page) => {
      await esc(page);
      await id(page, 'settings-menu');
      await id(page, `theme-${theme}`);
    }],
    [`${theme}-studio`, async (page) => {
      await esc(page);
      await id(page, 'track-name-Rhythm Guitar L');
      await id(page, 'lower-edit');
    }],
    [`${theme}-drums`, async (page) => {
      await id(page, 'track-name-Drums');
      await id(page, 'lower-edit');
    }],
    [`${theme}-sound`, async (page) => {
      await id(page, 'track-name-Rhythm Guitar L');
      await id(page, 'lower-sound');
    }],
    [`${theme}-mixer`, async (page) => id(page, 'lower-mixer')],
    [`${theme}-dialog`, async (page) => {
      await id(page, 'bar-menu');
      await id(page, 'bar-harmonize');
    }],
    [`${theme}-home`, async (page) => {
      await esc(page);
      await id(page, 'lower-edit');
      await id(page, 'nav-projects');
    }],
    [`${theme}-back`, async (page) => id(page, 'continue')],
  ];
  const rulerBar = (page, n, modifiers) => page.locator('[data-testid="ruler"] button[title^="Bar "]').nth(n - 1).click({ timeout: 5000, modifiers });
  const button = (page, name) => page.getByRole('button', { name, exact: true }).first().click({ timeout: 5000 });
  /** Four more bars (8 in all), section markers on bars 1, 3 and 5 plus a note on bar 3, through the bar menu. */
  const markSections = async (page) => {
    await esc(page);
    for (let i = 0; i < 4; i++) await id(page, 'add-bar-end');
    for (const [bar, name] of [[1, 'Intro'], [3, 'Verse'], [5, 'Chorus']]) {
      await esc(page);
      await rulerBar(page, bar);
      await id(page, 'bar-menu');
      await id(page, 'bar-section');
      await button(page, `Section ${name}`);
      if (bar === 3) {
        await page.getByTestId('bar-note').fill('palm mute loosely');
        await id(page, 'bar-note-save');
      }
    }
    await esc(page);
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
      ['bar-tempo', async (page) => id(page, 'bar-tempo')],
      ['section-panel', async (page) => {
        await id(page, 'bar-menu-back');
        await id(page, 'bar-section');
        await button(page, 'Section Intro');
      }],
      ['ruler-sections', markSections],
      ['sections-menu', async (page) => id(page, 'sections-menu')],
      ['editor', async (page) => {
        await esc(page);
        await id(page, 'tab-edit');
        await waitTab(page);
      }],
      ['transpose', async (page) => {
        await id(page, 'bar-menu');
        await id(page, 'bar-transpose');
        await button(page, 'Increase Semitones by 1');
        await button(page, 'Increase Semitones by 1');
      }],
      ['harmonize', async (page) => {
        await esc(page);
        await id(page, 'bar-menu');
        await id(page, 'bar-harmonize');
      }],
      ['tuning-editor', async (page) => {
        await esc(page);
        await customTuning(page);
      }],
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
      ['keyboard', async (page) => {
        await esc(page);
        await id(page, 'tab-tracks');
        await page.locator('[data-testid="ruler"] button[title^="Bar "]').first().tap().catch(() => {});
        await id(page, 'tab-edit');
        await id(page, 'keyboard-toggle');
        await page.getByTestId('kb-root').selectOption('2');
        await page.getByTestId('kb-scale').selectOption('minor');
      }],
      ['keyboard-lock-labels', async (page) => {
        await id(page, 'kb-lock');
        await id(page, 'kb-labels');
      }],
      ['key-finder', async (page) => {
        await id(page, 'more-menu');
        await id(page, 'more-keyfinder');
      }],
      ['drums-tracks', async (page) => {
        await esc(page);
        await id(page, 'kb-close');
        await id(page, 'tab-tracks');
        await id(page, 'track-name-Drums');
      }],
      ['drums-editor', async (page) => id(page, 'tab-edit')],
      ['groove-menu', async (page) => id(page, 'groove-menu')],
      ['drums-groove-chokes', async (page) => {
        await id(page, 'groove-skank');
        await id(page, 'choke-mode');
        const crash = page.locator('.drum-cell span[title^="Crash · "]').first();
        await crash.scrollIntoViewIfNeeded();
        const box = await crash.boundingBox();
        if (box) await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
      }],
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
      ['paper-home-settings', async (page) => {
        await id(page, 'home-settings');
        await id(page, 'theme-paper');
      }],
      ['paper-home', async (page) => esc(page)],
      ['paper-continue', async (page) => id(page, 'continue')],
      ...phoneThemed('paper'),
      ...phoneThemed('steel'),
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
      ['bar-tempo', async (page) => {
        await esc(page);
        await rulerBar(page, 3);
        await id(page, 'bar-menu');
        await id(page, 'bar-tempo');
      }],
      ['section-panel', async (page) => {
        await id(page, 'bar-menu-back');
        await id(page, 'bar-section');
      }],
      ['ruler-sections', markSections],
      ['tempo-ramp', async (page) => {
        await rulerBar(page, 5);
        await rulerBar(page, 8, ['Shift']);
        await id(page, 'tempo-button');
      }],
      ['tempo-ramped', async (page) => {
        await id(page, 'tempo-ramp');
        await esc(page);
      }],
      ['sections-menu', async (page) => {
        await rulerBar(page, 3);
        await id(page, 'sections-menu');
      }],
      ['transpose', async (page) => {
        await esc(page);
        await id(page, 'track-name-Rhythm Guitar L');
        await id(page, 'bar-menu');
        await id(page, 'bar-transpose');
        await button(page, 'Increase Semitones by 1');
        await button(page, 'Increase Semitones by 1');
      }],
      ['harmonize', async (page) => {
        await esc(page);
        await id(page, 'bar-menu');
        await id(page, 'bar-harmonize');
      }],
      ['sound', async (page) => {
        await esc(page);
        await id(page, 'lower-sound');
      }],
      ['mixer', async (page) => id(page, 'lower-mixer')],
      ['drums', async (page) => {
        await id(page, 'track-name-Drums');
        await id(page, 'lower-edit');
      }],
      ['groove-menu', async (page) => id(page, 'groove-menu')],
      ['drums-groove-chokes', async (page) => {
        await id(page, 'groove-skank');
        await id(page, 'choke-mode');
        const crash = page.locator('.drum-cell span[title^="Crash · "]').first();
        await crash.scrollIntoViewIfNeeded();
        const box = await crash.boundingBox();
        if (box) await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
      }],
      ['keyboard', async (page) => {
        await id(page, 'track-name-Rhythm Guitar L');
        await id(page, 'lower-edit');
        await id(page, 'keyboard-toggle');
        await page.getByTestId('kb-root').selectOption('2');
        await page.getByTestId('kb-scale').selectOption('minor');
      }],
      ['keyboard-lock-labels', async (page) => {
        await id(page, 'kb-lock');
        await id(page, 'kb-labels');
      }],
      ['key-finder', async (page) => {
        await id(page, 'bar-menu');
        await id(page, 'bar-keyfinder');
      }],
      ['kit-picker', async (page) => {
        await esc(page);
        await id(page, 'kb-close');
        await id(page, 'track-name-Drums');
        await id(page, 'lower-sound');
      }],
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
      ['paper-home-header', async (page) => id(page, 'theme-paper')],
      ['steel-home-header', async (page) => id(page, 'theme-steel')],
      ['graphite-studio', async (page) => {
        await id(page, 'theme-graphite');
        await id(page, 'continue');
      }],
      ...desktopThemed('paper'),
      ...desktopThemed('steel'),
    ],
  };
};
