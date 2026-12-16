import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { chromium } from 'playwright';

const root = fileURLToPath(new URL('../', import.meta.url));
const out = path.resolve(process.env.DESKTOP_SHOTS_DIR ?? path.join(root, '.shots'));
await fs.mkdir(out, { recursive: true });
const server = await createServer({ root, cacheDir: path.join(out, '.vite'), configFile: false, server: { host: '127.0.0.1', port: 0,
  watch: { ignored: ['**/src-tauri/**', '**/.shots/**'] }, fs: { allow: [path.resolve(root, '../..')] } },
  plugins: [{ name: 'desktop-shot-entry', transformIndexHtml: html => html.replace('/src/main.tsx', '/scripts/shots-bootstrap.mjs') }] });
let browser;
let checks = 0;
const check = (condition, message) => { assert(condition, message); checks++; };
const failures = [];
const drawerOnly = process.env.DESKTOP_SHOTS_SCENES === 'drawer';
const updatesOnly = process.env.DESKTOP_SHOTS_SCENES === 'updates';
const staminaOnly = process.env.DESKTOP_SHOTS_SCENES === 'stamina';
const importOnly = process.env.DESKTOP_SHOTS_SCENES === 'stamina-import';
const importShopOnly = process.env.DESKTOP_SHOTS_SCENES === 'stamina-import-shop';
const redesignOnly = process.env.DESKTOP_SHOTS_SCENES === 'stamina-redesign';
const arenaOnly = process.env.DESKTOP_SHOTS_SCENES === 'arena';
const statesOnly = process.env.DESKTOP_SHOTS_SCENES === 'states';
const dataOnly = process.env.DESKTOP_SHOTS_SCENES === 'data';
const usabilityOnly = process.env.DESKTOP_SHOTS_SCENES === 'usability';
const blessingOnly = process.env.DESKTOP_SHOTS_SCENES === 'blessing';
const prepOnly = process.env.DESKTOP_SHOTS_SCENES === 'prep';
const runDesktopPrepShots = async (harness) => (await import('../../../tests/support/desktop-prep-shots.mjs')).runDesktopPrepShots(harness);
const localIcons = process.env.UMALYTICS_GAMEDATA_DIR ?? path.join(os.homedir(), 'Documents/Coding Projects/UmaLytics-GameData/gametora');
const fixtureIcon = await fs.readFile(path.join(localIcons, 'icons/20051.webp')).catch(() => null);
const portraitDir = process.env.DESKTOP_SHOTS_PORTRAITS;
const teamLogo = await fs.readFile(path.join(root, 'src-tauri/icons/icon.png'));
try {
  await server.listen();
  browser = await chromium.launch({ headless: true });
  const origin = server.resolvedUrls.local[0];
  async function nav(page, name) {
    if (['Lobby', 'Draft', 'Umas'].includes(name)) {
      if (await page.locator('.sidebar').count()) await page.locator('.sidebar').getByRole('button', { name: 'Live', exact: true }).click();
      await page.getByRole('group', { name: 'Live view', exact: true }).getByRole('button', { name, exact: true }).click();
    } else await page.locator('.sidebar').getByRole('button', { name, exact: true }).click();
  }
  async function open(scene, width, height, prefs = {}, staminaMemory) {
    const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: ['stamina-redesign', 'stamina-import-shop', 'stamina-screenshot-import', 'stamina-finished-import', 'stamina-learn-import', 'blessing', 'stamina-capture'].includes(scene) ? 1.25 : 1 });
    page.setDefaultTimeout(20000);
    page.on('pageerror', error => failures.push(error.message));
    await page.route('https://**/*', async route => {
      if (route.request().resourceType() !== 'image') failures.push(`Unexpected network: ${route.request().url()}`);
      const filename = new URL(route.request().url()).pathname.split('/').at(-1);
      if (filename === 'fixture-team.png') return route.fulfill({ contentType: 'image/png', body: teamLogo });
      const portrait = portraitDir && /^chara_stand_\d{4}_\d{6}\.webp$/.test(filename) ? await fs.readFile(path.join(portraitDir, filename)).catch(() => null) : null;
      return portrait ? route.fulfill({ contentType: 'image/webp', body: portrait }) : route.abort();
    });
    await page.route('http://asset.localhost/**', route => fixtureIcon ? route.fulfill({ contentType: 'image/webp', body: fixtureIcon }) : route.abort());
    await page.exposeFunction('__resizeShot__', size => page.setViewportSize({ width: Math.round(size.width), height: Math.round(size.height) }));
    await page.addInitScript(({ scene, prefs, staminaMemory }) => {
      window.__SHOT_SCENE__ = scene;
      if (Object.keys(prefs).length && !localStorage.getItem('shots:shell.json:shell')) localStorage.setItem('shots:shell.json:shell', JSON.stringify(prefs));
      if (staminaMemory && !localStorage.getItem('shots:stamina.json:last-inputs-v1')) localStorage.setItem('shots:stamina.json:last-inputs-v1', JSON.stringify(staminaMemory));
    }, { scene, prefs, staminaMemory });
    await page.goto(origin);
    await page.locator('.app-shell').waitFor();
    await page.waitForFunction(() => window.__SHOT_CONTROL__.feedReady);
    if (scene !== 'stamina-missing-engine') await nav(page, 'Lobby');
    await page.evaluate(() => document.fonts.ready);
    if (scene === 'lobby' || scene === 'stamina-no-data') {
      try { await page.waitForFunction(() => document.querySelectorAll('.rank').length === 10 && [...document.querySelectorAll('.rank')].every(chip => chip.textContent.startsWith('#'))); }
      catch (error) { console.error(await page.locator('body').innerText()); throw error; }
    }
    return page;
  }
  async function shot(page, name, keepHover = false) {
    if (!keepHover) await page.mouse.move(page.viewportSize().width - 8, 8);
    await page.evaluate(() => document.fonts.ready);
    const errors = await page.evaluate(() => {
      const errors = [];
      for (const grid of document.querySelectorAll('.player-list')) {
        if (!document.querySelector('.compact') && innerWidth / (Number(getComputedStyle(document.documentElement).zoom) || 1) >= 1000) {
          const tops = [...grid.children].map(card => Math.round(card.getBoundingClientRect().top));
          if (new Set(tops).size > 1) errors.push('team cards wrap to a second row');
        }
      }
      for (const label of document.querySelectorAll('.kpi > .label')) {
        const range = document.createRange(); range.selectNodeContents(label);
        if (label.scrollWidth > label.clientWidth + 1) errors.push('KPI label overflows');
      }
      if (document.documentElement.scrollWidth > innerWidth) errors.push('document horizontal overflow');
      if (document.documentElement.scrollHeight > innerHeight) errors.push('document overflow outside the scrolling content');
      for (const element of document.querySelectorAll('body *')) {
        if (!(element instanceof HTMLElement) || element.closest('[hidden], .sr-only, select, script, style') || !element.getClientRects().length) continue;
        const style = getComputedStyle(element);
        if (style.display === 'none' || style.visibility === 'hidden') continue;
        if (element.scrollWidth > element.clientWidth + 1 && element.clientWidth > 0) errors.push(`horizontal overflow: ${element.className || element.tagName} in ${element.parentElement?.className}: ${element.textContent.slice(0, 60)} (${element.scrollWidth}/${element.clientWidth})`);
        for (const node of element.childNodes) {
          if (node.nodeType !== Node.TEXT_NODE || !node.textContent.trim()) continue;
          const range = document.createRange(); range.selectNodeContents(node);
          for (const rect of range.getClientRects()) {
            let scrollsX = false, scrollsY = false;
            for (let parent = element; parent; parent = parent.parentElement) {
              const ps = getComputedStyle(parent), bounds = parent.getBoundingClientRect();
              if (!scrollsX && ['hidden', 'clip'].includes(ps.overflowX) && (rect.left < bounds.left - 1 || rect.right > bounds.right + 1)) errors.push(`clipped text: ${node.textContent.trim()}`);
              if (!scrollsY && ['hidden', 'clip'].includes(ps.overflowY) && (rect.top < bounds.top - 1 || rect.bottom > bounds.bottom + 1)) errors.push(`clipped text: ${node.textContent.trim()}`);
              scrollsX ||= ['auto', 'scroll'].includes(ps.overflowX);
              scrollsY ||= ['auto', 'scroll'].includes(ps.overflowY);
            }
          }
        }
      }
      for (const select of document.querySelectorAll('select')) {
        if (!select.getClientRects().length) continue;
        const style = getComputedStyle(select);
        const context = document.createElement('canvas').getContext('2d');
        context.font = style.font;
        const textWidth = Math.max(...[...select.options].map(option => context.measureText(option.text).width));
        const available = select.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight) - (style.appearance === 'none' ? 0 : 22);
        if (textWidth > available + 1) errors.push(`clipped select text: ${select.getAttribute('aria-label') ?? select.closest('label')?.textContent} (${textWidth.toFixed(1)}/${available.toFixed(1)})`);
      }
      return [...new Set(errors)];
    });
    await page.screenshot({ path: path.join(out, `${name}.png`), fullPage: true });
    check(errors.length === 0, `${name}: ${errors.join('; ')}`);
    console.log(`PASS ${name}`);
  }
  function sendImages(dialog, type, count) {
    return dialog.evaluate(async (element, { type, count }) => {
      const canvas = document.createElement('canvas');
      const png = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
      const data = new DataTransfer();
      for (let i = 0; i < count; i++) data.items.add(new File([png], `fixture-${i}.png`, { type: 'image/png' }));
      const event = type === 'paste' ? new ClipboardEvent(type, { bubbles: true, clipboardData: data })
        : new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: data });
      (type === 'paste' ? element : element.querySelector('.import-drop')).dispatchEvent(event);
    }, { type, count });
  }
  async function screenshotImportShots() {
    const page = await open('stamina-screenshot-import', 1120, 980, { compactThreshold: 440 });
    await nav(page, 'Stamina');
    const tab = page.getByRole('tab', { name: 'Build', exact: true });
    const position = () => page.evaluate(() => {
      const rect = document.querySelector('.stamina-toolbar').getBoundingClientRect();
      const origin = document.querySelector('.stamina-layout').getBoundingClientRect();
      return [Math.round(rect.left - origin.left), Math.round(rect.top - origin.top), Math.round(rect.width)];
    });
    await page.getByRole('button', { name: 'Import from screenshots' }).waitFor();
    const originalPosition = await position();
    check(await tab.count() === 1 && await page.locator('.shop-budget').count() === 0, 'Build is available before applying a scan');
    await page.getByRole('button', { name: 'Assessment', exact: true }).click();
    await page.getByRole('button', { name: 'Import from screenshots' }).click();
    const dialog = page.getByRole('dialog', { name: 'Import from screenshots' });
    await dialog.waitFor();
    await shot(page, 'stamina-import-empty');
    await dialog.locator('input[type=file]').evaluate(input => {
      input.showPicker = () => { throw new DOMException('Picker unavailable', 'NotAllowedError'); };
    });
    await dialog.getByRole('button', { name: 'Choose images' }).click();
    await dialog.getByText('Couldn’t open the image picker. Paste or drop the screenshot instead.', { exact: true }).waitFor();
    await sendImages(dialog, 'paste', 1);
    await dialog.getByRole('list', { name: 'Scanned screenshots' }).getByText('Learn', { exact: true }).waitFor();
    check(await dialog.getByText('Couldn’t open the image picker.', { exact: false }).count() === 0, 'A successful paste clears the picker error');
    await sendImages(dialog, 'drop', 5);
    await dialog.getByText('Skills Learned screen', { exact: true }).waitFor();
    check(await dialog.getByText('Switch to the number view', { exact: true }).count() === 1, 'Chart screenshots request number view');
    const apply = dialog.locator('.import-apply');
    check(await apply.isEnabled() && await dialog.locator('.import-footer').getByText('Confirm the unique skill level.').count() === 1, 'Apply stays enabled while review is blocked');
    check(await dialog.getByLabel('Turf aptitude').inputValue() === 'S', 'Review shows scanned aptitude');
    check(await dialog.getByRole('spinbutton', { name: 'Stamina', exact: true }).inputValue() === '715', 'Review shows scanned stamina');
    const reviewUma = dialog.locator('.stamina-uma-trigger');
    await reviewUma.click();
    const reviewPicker = page.getByRole('dialog', { name: 'Choose Uma' });
    await reviewPicker.getByRole('searchbox').waitFor();
    await page.keyboard.press('Escape');
    await reviewPicker.waitFor({ state: 'hidden' });
    check(await dialog.isVisible() && await reviewUma.evaluate(el => el === document.activeElement), 'Esc closes only the Uma picker and returns focus to the import review');
    await dialog.getByRole('button', { name: 'Remove screenshot 2' }).click();
    await dialog.getByRole('button', { name: 'Remove screenshot 6' }).click();
    await shot(page, 'stamina-import-review-unknown');
    await dialog.getByRole('button', { name: 'Match skill' }).click();
    await dialog.getByRole('combobox', { name: 'Search skills' }).fill('Ignited');
    await dialog.getByRole('option', { name: 'Ignited Spirit WIT' }).click();
    await apply.click();
    check(await dialog.getByLabel('Unique skill level').evaluate(el => el === document.activeElement), 'Apply focuses the unconfirmed unique level');
    await dialog.getByLabel('Unique skill level').selectOption('5');
    await dialog.getByRole('spinbutton', { name: 'Stamina', exact: true }).fill('720');
    await apply.click();
    const panel = page.getByRole('tabpanel', { name: 'Build' });
    const shop = page.getByRole('region', { name: 'Skill shop' });
    const budget = shop.locator('.shop-budget');
    await budget.getByText('200 / 200 SP left', { exact: true }).waitFor();
    check(await tab.getAttribute('aria-selected') === 'true' && await panel.isVisible(), 'Applying a scan opens the Build tab in the build editor');
    check(JSON.stringify(await position()) === JSON.stringify(originalPosition) && await page.locator('.result-empty').count() === 0,
      'Applying a scan keeps the toolbar in place and gives the empty result space to the shop');
    await shot(page, 'stamina-scanned-skills');
    check(await panel.getByRole('region', { name: 'Owned' }).locator('.build-skill-row').count() === 3, 'Career and Obtained rows are locked and deduplicated');
    const fastPaced = panel.getByRole('region', { name: 'Owned' }).locator('.build-skill-row').filter({ hasText: 'Fast-Paced' });
    check(await fastPaced.getByText('Hint Lv 3 · 30% off', { exact: true }).count() === 1, 'Obtained rows retain their hints');
    check(await shop.getByText('Price mismatch · Scanned 170 SP', { exact: true }).count() === 1, 'Calculated and scanned prices are both visible on mismatch');
    await shot(page, 'stamina-import-price-mismatch');
    const arc = shop.getByRole('row').filter({ hasText: 'Refraction Arc' });
    const increaseCorners = shop.getByRole('button', { name: 'Increase tier for Medium Corners ○' });
    await arc.getByText('282 SP', { exact: true }).waitFor();
    await increaseCorners.click();
    await arc.getByText('212 SP', { exact: true }).waitFor();
    await shop.getByRole('button', { name: 'Increase tier for Medium Corners ◎' }).click();
    await arc.getByText('135 SP', { exact: true }).waitFor();
    await arc.scrollIntoViewIfNeeded();
    await shot(page, 'stamina-import-incremental-price');
    await shop.getByRole('button', { name: 'Decrease tier for Medium Corners ◎' }).click();
    await shop.getByRole('button', { name: 'Decrease tier for Medium Corners ○' }).click();
    const increase = shop.getByRole('button', { name: 'Increase tier for Go with the Flow' });
    await increase.click();
    await budget.getByText('80 / 200 SP left').waitFor();
    await shop.getByRole('button', { name: 'Increase tier for Lane Legerdemain' }).click();
    await budget.getByText('28 SP over budget').waitFor();
    check(await budget.getByText('-28 / 200 SP left', { exact: true }).count() === 1, 'The total remains visible when over budget');
    await shop.locator('.shop-scroll').evaluate(element => { element.scrollTop = 0; });
    await shot(page, 'stamina-import-over-budget');
    const run = shop.getByRole('button', { name: 'Run check', exact: true });
    await run.click();
    await page.locator('.stamina-headline').waitFor();
    const input = await page.evaluate(() => window.__SHOT_CONTROL__.calls.find(call => call.command === 'stamina_check').args.input);
    check(input.build.stats.stamina === 720 && input.build.skills.map(skill => skill.id).join(',') === '110311,200501,200542,210052'
      && input.build.skills[0].level === 5, 'Simulation uses the reviewed stats, level and highest selected tier');
    await run.scrollIntoViewIfNeeded();
    await shot(page, 'stamina-results-with-scan');
    await shop.getByRole('button', { name: 'Decrease tier for Lane Legerdemain' }).click();
    await page.getByText(/Inputs changed since this run/).waitFor();
    await page.reload();
    await nav(page, 'Stamina');
    await budget.getByText('80 / 200 SP left').waitFor();
    await page.getByRole('tab', { name: 'Build', exact: true }).click();
    check(await page.getByRole('spinbutton', { name: 'Stamina', exact: true }).inputValue() === '720', 'Scan, edits and selected tier survive reload');
    await page.setViewportSize({ width: 440, height: 860 });
    await tab.click();
    const narrowPanel = shop.locator('.shop-scroll');
    const narrowLayout = await narrowPanel.evaluate(element => {
      const initial = element.scrollTop;
      element.scrollTop = element.scrollHeight;
      const scrolls = element.scrollTop > initial;
      element.scrollTop = initial;
      const noOverflow = [element, ...element.querySelectorAll('td, th')].every(row => row.scrollWidth <= row.clientWidth + 1);
      return { scrolls, noOverflow, scale: devicePixelRatio };
    });
    check(narrowLayout.scale === 1.25 && narrowLayout.scrolls && narrowLayout.noOverflow, 'Scanned skill rows fit and scroll inside the editor at 440px and 125% scaling');
    await shop.scrollIntoViewIfNeeded();
    await narrowPanel.evaluate(element => { element.scrollTop = 0; });
    await shot(page, 'stamina-scanned-skills-440');
    await page.setViewportSize({ width: 1120, height: 980 });
    await page.evaluate(() => localStorage.setItem('shots:hide-screenshot-import', '1'));
    await page.reload();
    await nav(page, 'Stamina');
    await page.getByRole('complementary', { name: 'Build editor' }).waitFor();
    check(await tab.count() === 1 && await budget.count() === 0 && await page.getByRole('button', { name: 'Import from screenshots' }).count() === 0, 'Hidden catalog exposes neither the import action nor the restored scan');
    await page.getByRole('tab', { name: 'Build' }).click();
    await page.getByRole('spinbutton', { name: 'Stamina', exact: true }).fill('725');
    await page.waitForFunction(() => JSON.parse(localStorage.getItem('shots:stamina.json:last-inputs-v1')).input.build.stats.stamina === 725);
    await page.evaluate(() => localStorage.removeItem('shots:hide-screenshot-import'));
    await page.reload();
    await nav(page, 'Stamina');
    await tab.click();
    await budget.getByText('80 / 200 SP left').waitFor();
    await shop.getByRole('button', { name: 'Add any skill', exact: true }).click();
    await shop.getByRole('combobox', { name: 'Search skills' }).fill('Replay Recovery II');
    await shop.getByRole('option', { name: 'Replay Recovery II', exact: true }).click();
    check(await panel.getByRole('region', { name: 'Owned' }).getByText('Replay Recovery II', { exact: true }).count() === 1 &&
      await budget.getByText('80 / 200 SP left').count() === 1, 'A manual skill can augment a scan without spending SP');
    const restoredPosition = await position();
    await shop.getByRole('button', { name: 'Remove scan' }).click();
    check(await budget.count() === 0 && await page.locator('.result-empty').count() === 1 &&
      JSON.stringify(await position()) === JSON.stringify(restoredPosition), 'Removing the scan restores the empty result and keeps the toolbar in place');
    const undo = page.getByRole('button', { name: 'Undo import' });
    await undo.click();
    check(await page.getByRole('spinbutton', { name: 'Stamina', exact: true }).inputValue() === '600' && await undo.count() === 0, 'Undo import restores the pre-import build after reload');
    await page.close();
  }
  async function finishedImportShots() {
    const page = await open('stamina-finished-import', 1120, 900);
    await nav(page, 'Stamina');
    await page.getByRole('button', { name: 'Assessment', exact: true }).click();
    await page.getByRole('button', { name: 'Import from screenshots' }).click();
    const dialog = page.getByRole('dialog', { name: 'Import from screenshots' });
    await sendImages(dialog, 'drop', 2);
    await dialog.getByText('Finished Uma Details · Skills', { exact: true }).last().waitFor();
    await page.waitForFunction(() => document.querySelectorAll('.import-sources > li').length === 2);
    check(await dialog.getByLabel('Unique skill level').inputValue() === '5', 'Finished Uma review keeps the scanned unique level');
    check(await dialog.getByLabel('Skill Points').count() === 0, 'Finished Uma review needs no SP');
    const apply = dialog.locator('.import-apply');
    check(await apply.isEnabled() && await dialog.locator('.import-footer').getByText('Match 2 unknown skills.').count() === 1, 'Circle suggestions need confirmation');
    const smallPanelHint = dialog.getByText('For finished Umas, a larger game window reads skill names more reliably.');
    check(await smallPanelHint.isVisible(), 'Small finished Details with unresolved chips shows the window-size hint');
    check(await dialog.getByRole('button', { name: 'Match skill' }).count() === 0, 'A clear circle family shows two direct choices');
    await shot(page, 'stamina-import-variant-choice');
    const doubleCircle = dialog.getByRole('button', { name: 'Medium Corners ◎', exact: true });
    await doubleCircle.click();
    check(await dialog.locator('.import-footer').getByText('Match the unknown skill.').count() === 1, 'A direct choice resolves only its row');
    await dialog.getByRole('button', { name: 'Accept suggestions' }).click();
    check(await doubleCircle.getAttribute('aria-pressed') === 'true', 'Bulk acceptance preserves manual choices');
    check(await dialog.getByRole('button', { name: 'Summer Runner ○', exact: true }).getAttribute('aria-pressed') === 'true', 'Bulk acceptance resolves suggested variants');
    check(await smallPanelHint.count() === 0, 'Confirming the chips clears the window-size hint');
    await shot(page, 'stamina-import-finished-review');
    await apply.click();
    const panel = page.getByRole('tabpanel', { name: 'Build' });
    await panel.getByRole('heading', { name: 'Owned' }).waitFor();
    check(await panel.getByRole('region', { name: 'Owned' }).locator('.build-skill-row').count() === 4 && await panel.getByRole('group', { name: /Purchase tier/ }).count() === 0, 'Finished skills are deduplicated and locked');
    await shot(page, 'stamina-import-finished-build');
    await page.reload();
    await nav(page, 'Stamina');
    await panel.getByRole('heading', { name: 'Owned' }).waitFor();
    await page.getByRole('tab', { name: 'Build', exact: true }).click();
    check(await page.getByRole('spinbutton', { name: 'Stamina', exact: true }).inputValue() === '669', 'Finished build survives reload');
    await page.close();
  }
  async function learnOnlyImportShots() {
    const page = await open('stamina-learn-import', 1120, 980);
    await nav(page, 'Stamina');
    await page.getByRole('button', { name: 'Import from screenshots' }).click();
    const dialog = page.getByRole('dialog', { name: 'Import from screenshots' });
    await sendImages(dialog, 'drop', 3);
    await page.waitForFunction(() => document.querySelectorAll('.import-sources > li').length === 3);
    check(await dialog.getByText('No skills read on this screenshot. Make the game window larger or recapture.').count() === 1, 'An empty Learn capture has a recapture hint');
    const apply = dialog.locator('.import-apply');
    const level = dialog.getByLabel('Unique skill level');
    check(await level.inputValue() === '' && await dialog.locator('.import-footer').getByText('Confirm the unique skill level.').count() === 1, 'Learn alone cannot supply the unique level');
    await shot(page, 'stamina-import-learn-only');
    await level.selectOption('5');
    check(await apply.isEnabled(), 'Attributes and Learn can apply without Career Skills');
    await apply.click();
    await page.getByRole('region', { name: 'Owned' }).getByRole('combobox', { name: 'Fresh☆Parlor level' }).waitFor();
    check(await page.getByRole('region', { name: 'Skill shop' }).count() === 0, 'A scan with no offers has no shop');
    await page.close();
  }
  async function captureShots() {
    const page = await open('stamina-capture', 1120, 980, { compactThreshold: 440 });
    await nav(page, 'Stamina');
    const openImport = page.getByRole('button', { name: 'Import from screenshots' });
    const dialog = page.getByRole('dialog', { name: 'Import from screenshots' });
    const capture = dialog.getByRole('button', { name: 'Capture game window' });
    const count = () => page.evaluate(() => window.__SHOT_CONTROL__.calls.filter(call => call.command === 'capture_stamina_screenshot').length);
    const hotkey = () => page.evaluate(() => window.__SHOT_CONTROL__.emit('stamina-capture-hotkey'));
    const close = async () => {
      await dialog.getByRole('button', { name: 'Close import' }).click();
      await dialog.waitFor({ state: 'hidden' });
      await page.waitForFunction(() => window.__SHOT_CONTROL__.captureHotkey === false);
    };
    await openImport.click();
    await dialog.getByText('works while the game has focus.').waitFor();
    check(await page.evaluate(() => window.__SHOT_CONTROL__.captureHotkey), 'Opening import registers the global shortcut');
    check(await capture.isEnabled() && await dialog.getByRole('button', { name: 'Choose images' }).isVisible(), 'Capture and image picker are both available');
    await shot(page, 'stamina-capture-button');

    const errors = [
      'Restore the minimized Umamusume window before capturing.',
      'Umamusume is not running.',
      'Game window capture is unsupported on this Windows build.',
      'The game window could not be captured.',
    ];
    for (const [index, error] of errors.entries()) {
      await page.evaluate(text => { window.__SHOT_CONTROL__.captureError = text; }, error);
      await capture.click();
      await dialog.getByRole('alert').getByText(error, { exact: true }).waitFor();
      check(await capture.isEnabled(), 'A capture error leaves the button available for retry');
      if (index === 0) await shot(page, 'stamina-capture-minimized');
    }
    await page.evaluate(() => {
      const control = window.__SHOT_CONTROL__;
      delete control.captureError;
      control.waitForCapture = new Promise(resolve => { control.finishCapture = resolve; });
    });
    await capture.click();
    check(await dialog.getByRole('button', { name: 'Capturing…' }).isDisabled(), 'Capture button is disabled while a frame is being read');
    await hotkey();
    check(await count() === errors.length + 1, 'Hotkey does not start a second capture while one is pending');
    await page.evaluate(() => window.__SHOT_CONTROL__.finishCapture());
    const tiles = dialog.getByRole('list', { name: 'Scanned screenshots' }).getByRole('listitem');
    await tiles.getByText('Learn', { exact: true }).waitFor();
    await dialog.getByRole('status').getByText('Game screenshot added', { exact: true }).waitFor();
    check(await tiles.getByText('7 skill rows').isVisible(), 'Capture creates an ordinary classified screenshot tile');
    check(await dialog.getByRole('alert').count() === 0, 'A successful retry clears the capture error');
    await shot(page, 'stamina-capture-tile');

    await hotkey();
    await page.waitForFunction(() => document.querySelectorAll('.import-sources li').length === 2);
    check(await page.evaluate(() => window.__SHOT_CONTROL__.calls.filter(call => call.command === 'capture_stamina_screenshot').at(-1).args.fromButton === false), 'Global shortcut calls the background capture path');
    await close();
    const closedCount = await count();
    await hotkey();
    check(await count() === closedCount, 'Closing import unregisters the shortcut and removes the event listener');

    await page.evaluate(() => { window.__SHOT_CONTROL__.shortcutTaken = true; });
    await openImport.click();
    await dialog.getByRole('status').getByText('Ctrl+Shift+U is already in use.', { exact: true }).waitFor();
    check(await capture.isEnabled(), 'Shortcut conflict leaves the capture button enabled');
    await capture.click();
    await tiles.getByText('Learn', { exact: true }).waitFor();
    check(await tiles.count() === 1, 'Capture button works when the shortcut is taken');
    await close();
    await page.evaluate(() => { window.__SHOT_CONTROL__.shortcutTaken = false; });
    await openImport.click();
    await dialog.getByText('works while the game has focus.').waitFor();
    const start = dialog.getByRole('button', { name: 'Start scanning' });
    const stop = dialog.getByRole('button', { name: 'Stop', exact: true });
    const startScan = async () => {
      await start.click();
      await page.waitForFunction(() => !!window.__SHOT_CONTROL__.scrolling);
    };
    await startScan();
    await dialog.getByText('Learn · 0 skills so far', { exact: true }).waitFor();
    await page.evaluate(() => {
      window.__SHOT_CONTROL__.scrolling.scan(0);
      window.__SHOT_CONTROL__.scrolling.scan(4);
    });
    await dialog.getByText('Learn · 7 skills so far', { exact: true }).waitFor();
    check(await tiles.count() === 2, 'Settled views reach review and overlapping skills are counted once');
    await shot(page, 'stamina-scrolling-on');
    await hotkey();
    await page.waitForFunction(() => document.querySelectorAll('.import-sources li').length === 3);
    check(await stop.isVisible(), 'The capture shortcut works during a scrolling scan');
    await dialog.getByText('Game screenshot added', { exact: true }).waitFor({ state: 'hidden' });
    await stop.click();
    await page.waitForFunction(() => !window.__SHOT_CONTROL__.scrolling);
    check(await start.isVisible() && await tiles.count() === 3, 'Stop keeps the scanned tiles for review');
    await shot(page, 'stamina-scrolling-off');
    await startScan();
    await page.evaluate(() => window.__SHOT_CONTROL__.scrolling.finish());
    await start.waitFor();
    check(await dialog.getByText('skills so far').count() === 0, 'Session completion returns to the idle state');
    await startScan();
    await close();
    await page.waitForFunction(() => !window.__SHOT_CONTROL__.scrolling);
    check(await page.evaluate(() => window.__SHOT_CONTROL__.calls.filter(call => call.command === 'stop_stamina_scrolling_scan').length === 2), 'Closing import stops the current scrolling session');
    await page.close();
  }

  async function importShots() {
    await importShopShots();
    await screenshotImportShots();
    await finishedImportShots();
    await learnOnlyImportShots();
    await captureShots();
    await fullStatsShots();
  }

  async function importShopShots() {
    for (const [width, height] of [[1280, 800], [1000, 700], [440, 860]]) {
      const name = scene => `import-shop-${scene}-${width}x${height}`;
      const memory = width === 1280 ? { input: { build: { umaCardId: 103102, skills: [{ id: 110311, level: 5 }, { id: 910311, level: 1 }] } } } : undefined;
      const page = await open('stamina-import-shop', width, height, { compactThreshold: 440 }, memory);
      await nav(page, 'Stamina');
      const editor = page.getByRole('complementary', { name: 'Build editor' });
      const shop = page.getByRole('region', { name: 'Skill shop' });
      const openImport = editor.getByRole('button', { name: 'Import from screenshots' });
      const dialog = page.getByRole('dialog', { name: 'Import from screenshots' });
      const guide = dialog.getByRole('region', { name: 'Capture guide' });
      const apply = dialog.locator('.import-apply');
      const footer = dialog.locator('.import-footer');
      const body = dialog.locator('.import-dialog-body');
      const capture = dialog.getByRole('button', { name: 'Capture game window', exact: true });
      const start = dialog.getByRole('button', { name: 'Start scanning', exact: true });
      const checked = () => guide.locator('li[data-ready=true]').count();
      const position = () => footer.evaluate(el => el.getBoundingClientRect().bottom);
      const begin = async () => {
        await start.click();
        await page.waitForFunction(() => !!window.__SHOT_CONTROL__.scrolling);
      };
      await editor.waitFor();
      check(await shop.count() === 0 && await editor.getByRole('button', { name: 'Add any skill' }).count() === 1 &&
        await page.locator('.result-empty').count() === 1, 'Manual Build keeps the empty result with no shop');
      if (width === 1280) {
        const owned = editor.getByRole('region', { name: 'Owned' });
        await owned.getByText('Unique', { exact: true }).waitFor();
        check(await owned.getByText('Fresh☆Parlor', { exact: true }).count() === 2 && !(await owned.innerText()).includes('(inherited)'),
          'Owned preserves both same-name skills and marks the original unique');
      }
      await editor.scrollIntoViewIfNeeded();
      await shot(page, name('build-without-scan'));
      await openImport.click();
      await guide.waitFor();
      check(await guide.getByRole('button', { name: 'Before buying skills' }).getAttribute('aria-pressed') === 'true' &&
        await checked() === 0 && await page.evaluate(() => devicePixelRatio) === 1.25, 'Empty guide defaults to the in-career flow at 125%');
      check(await guide.locator('li[aria-current=step] strong').allTextContents().then(values => values.join(',') === 'Skills,Learn'), 'The current step uses the game’s exact button labels');
      await shot(page, name('empty-guide'));
      await apply.click();
      check(await capture.evaluate(el => el === document.activeElement) && await footer.getByText('Capture a stats screen first.').count() === 1,
        'Blocked empty Apply focuses capture');
      await guide.getByRole('button', { name: 'A finished Uma' }).click();
      check(await apply.innerText() === 'Apply build' && await guide.locator('li').count() === 3, 'Finished guide has three steps and a finished build label');
      await guide.getByRole('button', { name: 'Before buying skills' }).click();
      await capture.click();
      await dialog.getByLabel('Unique skill level').waitFor();
      check(await checked() === 2, 'Full Stats capture checks both opening steps');
      await begin();
      await page.evaluate(() => {
        const control = window.__SHOT_CONTROL__;
        control.holdDrain = true;
        control.scrolling.queue(3);
        control.scrolling.scan('learn');
      });
      await page.waitForFunction(() => document.querySelectorAll('.import-steps li[data-ready=true]').length === 3);
      check(await guide.locator('li[aria-current=step]').getByText('Apply to build', { exact: true }).count() === 1, 'Learn offers check the scan step');
      await body.evaluate(el => { el.scrollTop = 0; });
      const bottom = await position();
      await shot(page, name('mid-scan'));
      await apply.click();
      await footer.getByRole('button', { name: 'Finishing 2 views…' }).waitFor();
      check(await apply.isEnabled() && await position() === bottom, 'Finishing leaves Apply enabled and pinned');
      check(await page.evaluate(() => window.__SHOT_CONTROL__.calls.some(call => call.command === 'stop_stamina_scrolling_scan' && call.args.drain)), 'Apply requests a native drain');
      await shot(page, name('finishing-views'));
      await page.evaluate(() => {
        const scan = window.__SHOT_CONTROL__.scrolling;
        scan.scan('extra');
        scan.scan('unknown');
        scan.finish();
      });
      await footer.getByText('Match the unknown skill.', { exact: true }).waitFor();
      const match = dialog.getByRole('button', { name: 'Match skill', exact: true });
      await page.waitForFunction(() => document.activeElement?.textContent === 'Match skill');
      check(await match.evaluate(el => el === document.activeElement) && await shop.count() === 0, 'A queued unknown skill blocks apply and receives focus');
      await shot(page, name('blocked-apply'));
      await match.click();
      const reviewSearch = dialog.getByRole('combobox', { name: 'Search skills' });
      await reviewSearch.fill('Fresh☆Parlor');
      check(await dialog.getByRole('option', { name: 'Fresh☆Parlor, unique skill', exact: true }).count() === 1,
        'The review picker distinguishes the unique from the same-name inherited skill');
      if (width === 1280) {
        await guide.locator('li').first().dispatchEvent('pointerdown');
        await reviewSearch.waitFor({ state: 'hidden' });
        check(await dialog.isVisible(), 'An outside pointer down closes only the review picker');
        await match.click();
        await reviewSearch.fill('Fresh☆Parlor');
      }
      await dialog.getByRole('option', { name: 'Fresh☆Parlor', exact: true }).click();
      check(await dialog.locator('.skill-chip').getByText('Fresh☆Parlor', { exact: true }).count() === 1, 'The selected chip uses the short name');
      check(/^Apply \d+ skills and stats$/.test(await apply.innerText()), 'Apply states the reviewed skill count and stats');
      await apply.click();
      await shop.waitFor();
      check(await page.getByRole('region', { name: 'Result', exact: true }).count() === 0, 'The shop takes the main column before the first check');
      await editor.getByRole('button', { name: 'Open skill shop' }).click();
      check(await shop.evaluate(el => el === document.activeElement), 'Build’s shop link focuses the card');
      const shopScroll = shop.locator('.shop-scroll');
      const shopTop = () => shop.locator('.shop-header').evaluate(el => el.getBoundingClientRect().top);
      const headerTop = await shopTop();
      await shopScroll.evaluate(el => { el.scrollTop = el.scrollHeight; });
      check(await shopTop() === headerTop, 'The SP and Buying header stays pinned when offers scroll');
      await shopScroll.evaluate(el => { el.scrollTop = 0; });
      await shot(page, name('shop-all'));
      const filter = shop.getByRole('group', { name: 'Filter skill offers' });
      check((await filter.getByRole('button').allTextContents()).join(',') === 'All,Recoveries,Gold', 'The shop keeps all unaffordable offers visible');
      check(await shop.locator('td[title="23 SP over"].muted').count() === 1 && await shop.locator('td[title$=" SP over"]').count() === 1 &&
        await shop.getByRole('button', { name: 'Increase tier for Swinging Maestro', exact: true }).isEnabled(),
        'Only the over-budget row is muted and it stays purchasable');
      if (width === 1280) {
        await shot(page, name('shop-before-check'));
        const add = shop.getByRole('button', { name: 'Add any skill', exact: true });
        const manualSearch = shop.getByRole('combobox', { name: 'Search skills' });
        const cancel = shop.getByRole('button', { name: 'Cancel', exact: true });
        await add.click();
        await manualSearch.fill('Recovery');
        await shot(page, name('skill-picker-open'));
        await cancel.click();
        await page.waitForFunction(() => document.activeElement?.textContent === 'Add any skill');
        check(await add.evaluate(el => el === document.activeElement), 'Cancel returns focus to the shop Add button');
        await add.click();
        await manualSearch.press('Escape');
        await page.waitForFunction(() => document.activeElement?.textContent === 'Add any skill');
        check(await add.evaluate(el => el === document.activeElement), 'Escape returns focus to the shop Add button');
        await add.click();
        await filter.getByRole('button', { name: 'Gold', exact: true }).click();
        await manualSearch.waitFor({ state: 'hidden' });
        check(await filter.getByRole('button', { name: 'Gold', exact: true }).getAttribute('aria-pressed') === 'true', 'Outside click closes the picker and activates its target');
        await filter.getByRole('button', { name: 'All', exact: true }).click();
        await shop.getByRole('button', { name: 'Increase tier for Fresh☆Parlor', exact: true }).click();
        await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
        await shop.getByRole('button', { name: 'Copy list', exact: true }).click();
        await shop.getByText('List copied', { exact: true }).waitFor();
        check(await page.evaluate(() => navigator.clipboard.readText()) === 'Fresh☆Parlor — 200 SP', 'Copy list uses the short name');
        await shop.getByRole('button', { name: 'Decrease tier for Fresh☆Parlor', exact: true }).click();
      }
      await filter.getByRole('button', { name: 'Recoveries', exact: true }).click();
      await shop.getByRole('button', { name: 'Recovery', exact: true }).click();
      const heal = shop.getByText('5.5% HP', { exact: true });
      check(await heal.getAttribute('title') === '5.5% HP if it activates', 'Recovery column shows conditional base HP');
      const hpBefore = await shop.getByRole('table').innerText();
      await shop.getByRole('button', { name: 'Run check', exact: true }).click();
      await page.locator('.stamina-headline').waitFor();
      check(await shop.getByRole('table').innerText() === hpBefore, 'A run leaves shop HP percentages unchanged');
      check(await page.locator('.stamina-results + .skill-shop').count() === 1, 'A completed result appears above the shop');
      await shot(page, name('shop-recoveries'));
      await filter.getByRole('button', { name: 'All', exact: true }).click();
      const search = shop.getByRole('searchbox', { name: 'Search skill offers' });
      await search.fill('Keep Going!');
      check(await shop.getByText('−2% HP', { exact: true }).count() === 1 && await shop.getByText('Drain', { exact: true }).count() === 1,
        'A drain is signed and tagged');
      await search.fill('');
      await shop.getByRole('button', { name: 'Increase tier for Swinging Maestro', exact: true }).click();
      await shop.getByText('23 SP over budget', { exact: true }).waitFor();
      check(await shop.getByText('1 · 323 SP', { exact: true }).count() === 1 && await shop.locator('tr[data-bought=true]').count() === 1,
        'A tier selection updates Buying, budget, and the highlighted row');
      await shopScroll.evaluate(el => { el.scrollTop = 0; });
      await shot(page, name('shop-over-budget'));
      await editor.scrollIntoViewIfNeeded();
      await shot(page, name('build-with-scan'));

      if (width === 1280) {
        await openImport.click();
        await capture.click();
        await dialog.getByLabel('Unique skill level').waitFor();
        await begin();
        await page.evaluate(() => { window.__SHOT_CONTROL__.scrolling.queue(2); window.__SHOT_CONTROL__.scrolling.scan('learn'); });
        await page.waitForFunction(() => document.querySelectorAll('.import-steps li[data-ready=true]').length === 3);
        await apply.click();
        await footer.getByRole('button', { name: 'Finishing 1 view…' }).waitFor();
        await page.evaluate(() => { const scan = window.__SHOT_CONTROL__.scrolling; scan.scan('extra'); scan.finish(); });
        await dialog.waitFor({ state: 'hidden' });
        await shop.getByRole('button', { name: 'All', exact: true }).click();
        await search.fill('Medium Corners');
        check(await shop.getByText('Medium Corners ○', { exact: true }).count() === 1, 'Partially queued views are drained and applied automatically');

        await openImport.click();
        await guide.getByRole('button', { name: 'A finished Uma' }).click();
        await begin();
        await page.evaluate(() => { window.__SHOT_CONTROL__.scrolling.queue(1); window.__SHOT_CONTROL__.scrolling.scan('finished'); });
        await page.waitForFunction(() => document.querySelectorAll('.import-steps li[data-ready=true]').length === 2);
        check(await page.evaluate(() => window.__SHOT_CONTROL__.calls.filter(call => call.command === 'scan_stamina_while_scrolling').at(-1).args.finishedUma), 'Finished guide starts the Details sampler');
        await apply.click();
        await page.evaluate(() => window.__SHOT_CONTROL__.scrolling.finish());
        await dialog.waitFor({ state: 'hidden' });
        check(await shop.count() === 0, 'Finished scan applies Owned skills without a shop');
      }
      await page.close();
    }
  }

  async function fullStatsShots() {
    const page = await open('stamina-full-stats', 1120, 980, { compactThreshold: 440 });
    await nav(page, 'Stamina');
    await page.getByRole('button', { name: 'Import from screenshots' }).click();
    const dialog = page.getByRole('dialog', { name: 'Import from screenshots' });
    await sendImages(dialog, 'paste', 1);
    await dialog.getByText('Uma Details · Conditions', { exact: true }).waitFor();
    check(await dialog.getByRole('spinbutton', { name: 'Speed' }).inputValue() === '1193', 'Full Stats Conditions supplies current stats');
    await sendImages(dialog, 'paste', 2);
    await dialog.getByRole('list', { name: 'Scanned screenshots' }).getByText('Learn', { exact: true }).waitFor();
    check(await dialog.getByLabel('Unique skill level').inputValue() === '5', 'Full Stats Skills supplies the unique level');
    await dialog.getByRole('button', { name: 'Remove screenshot 1' }).click();
    const apply = dialog.locator('.import-apply');
    check(await apply.isEnabled(), 'Full Stats Skills and Learn can apply together');
    await shot(page, 'stamina-full-stats-review');
    await apply.click();
    const scanned = page.getByRole('region', { name: 'Skill shop' });
    await scanned.getByText('Remove Tokyo Racecourse ×', { exact: true }).waitFor();
    check(await scanned.getByText('Estimated upgrade price', { exact: true }).isVisible(), 'Positive upgrade from a debuff is marked estimated');
    await shot(page, 'stamina-remove-negative-skill');
    const purchase = scanned.getByRole('button', { name: 'Buy removal for Tokyo Racecourse ×', exact: true });
    await purchase.click();
    await scanned.getByText('150 / 200 SP left', { exact: true }).waitFor();
    await scanned.getByRole('button', { name: 'Increase tier for Tokyo Racecourse ○' }).click();
    await scanned.getByText('60 / 200 SP left', { exact: true }).waitFor();
    await page.close();
  }
  async function staminaRedesignShots() {
    const storageKey = 'shots:stamina.json:last-inputs-v1';
    for (const [width, height] of [[1280, 800], [1000, 700], [440, 860]]) {
      const race = { map_id: 'hanshin-3200-turf-outer-to-inner', ground_condition: 1, weather: 1, season: 4 };
      const build = {
        umaCardId: 106802, running_style: 1, stats: { speed: 1193, stamina: 650, pow: 814, guts: 652, wiz: 681 },
        skills: [{ id: 110681, level: 5 }],
      };
      const page = await open('stamina-redesign', width, height, { compactThreshold: 440 }, {
        input: { race, build }, buildTab: 'attributes', recentUmas: [106201, 103102],
      });
      const name = suffix => `stamina-followup-${suffix}-${width}x${height}`;
      await nav(page, 'Stamina');
      const requirement = page.getByRole('button', { name: 'Requirement' });
      const assessment = page.getByRole('button', { name: 'Assessment' });
      const editor = page.getByRole('complementary', { name: 'Build editor' });
      const tab = editor.getByRole('tab', { name: 'Build' });
      const stamina = editor.getByRole('spinbutton', { name: 'Stamina', exact: true });
      const undo = editor.getByRole('button', { name: 'Undo import' });
      const header = editor.locator('.build-import-actions');
      const strategy = page.locator('.build-attributes [aria-label="Strategy"]');
      const scroll = editor.locator('.skills-scroll');
      await editor.waitFor();
      check(await tab.getAttribute('aria-selected') === 'true' && (await editor.getByRole('tab').allTextContents()).join(',') === 'Build,Race,Presets', 'Attributes migrates to Build');
      check(await requirement.getAttribute('aria-pressed') === 'true' && await stamina.count() === 0 && !(await header.innerText()).includes('650'), 'Requirement hides stamina from the fields and header');
      check(await undo.count() === 0 && await editor.getByRole('button', { name: 'Add any skill' }).count() === 1, 'Build without an import offers skill search and omits Undo');
      await assessment.click();
      check(await stamina.inputValue() === '650' && await page.evaluate(() => devicePixelRatio) === 1.25, 'Assessment uses the saved stamina at 125%');
      if (width >= 1000) {
        check(await editor.evaluate(el => Math.abs(el.getBoundingClientRect().bottom - el.parentElement.getBoundingClientRect().bottom) < 2), 'Editor fills the available height');
        check(await page.locator('.stamina-content').evaluate(el => el.scrollHeight <= el.clientHeight + 1), 'Build fits without page scrolling at desktop widths');
      }
      await editor.scrollIntoViewIfNeeded();
      await shot(page, name('build-without-scan'));

      const trigger = editor.locator('.stamina-uma-trigger');
      await trigger.scrollIntoViewIfNeeded();
      const strategyRect = await strategy.boundingBox();
      await trigger.click();
      const picker = page.getByRole('dialog', { name: 'Choose Uma' });
      const search = picker.getByRole('searchbox', { name: 'Search Umas' });
      await search.waitFor();
      check(await search.evaluate(el => el === document.activeElement), 'Opening the picker focuses search');
      check(JSON.stringify(await strategy.boundingBox()) === JSON.stringify(strategyRect), 'Opening the picker leaves Strategy in place');
      check(await picker.getByRole('region', { name: 'Recent' }).getByRole('button').count() === 2, 'Recent shows the saved Uma cards');
      const grid = await picker.locator('.stamina-uma-grid').evaluate(el => ({ total: el.scrollHeight, visible: el.clientHeight }));
      check(grid.total > grid.visible, `The portrait grid scrolls inside the dialog (${grid.total}/${grid.visible})`);
      check(await picker.locator('.stamina-uma-grid button').evaluateAll(cards => cards.every(card => {
        const row = card.getBoundingClientRect();
        return [...card.children].every(child => {
          const bounds = child.getBoundingClientRect();
          return bounds.top >= row.top && bounds.bottom <= row.bottom;
        });
      })), 'Portraits and titles fit inside each grid card');
      await shot(page, name('uma-picker'));
      await page.keyboard.press('Escape');
      await picker.waitFor({ state: 'hidden' });
      await page.waitForFunction(() => document.activeElement?.classList.contains('stamina-uma-trigger'));
      await trigger.click();
      await search.fill('kitasan');
      await search.press('Enter');
      await picker.waitFor({ state: 'hidden' });
      await page.waitForFunction(key => JSON.parse(localStorage.getItem(key))?.recentUmas[0] === 106802, storageKey);

      const run = page.getByRole('button', { name: 'Run check' });
      await run.click();
      await page.locator('.stamina-headline').waitFor();
      const details = page.locator('.run-details');
      const fold = details.locator('summary');
      const view = details.getByRole('group', { name: 'Run details view' });
      await fold.click();
      await fold.evaluate(el => el.scrollIntoView({ block: 'start' }));
      check(await details.locator('details').count() === 0 && !(await details.innerText()).includes(' effective'), 'Summary omits equal effective values and has one fold');
      await shot(page, name('run-summary'));
      await view.getByRole('button', { name: 'Chart' }).click();
      check(await details.locator('.joint-curve').count() === 1, 'Chart still shows joint chance');
      await fold.evaluate(el => el.scrollIntoView({ block: 'start' }));
      await shot(page, name('run-chart'));
      await view.getByRole('button', { name: 'Table' }).click();
      const table = details.getByRole('table', { name: 'Per-stamina results' });
      const rows = await table.locator('tbody th').allTextContents();
      check(rows[0] === '650' && rows[1] === '750' && rows.at(-1) === '1,200' && rows.length === 11, 'Table trims both plateau tails and keeps out-of-range stamina');
      check(await table.locator('.current-row').getByRole('rowheader', { name: '650' }).count() === 1 &&
        await table.locator('.current-row + .stamina-table-gap').count() === 1, 'Current stamina is highlighted and separated by a gap');
      await fold.evaluate(el => el.scrollIntoView({ block: 'start' }));
      await shot(page, name('run-table'));

      await page.evaluate(key => {
        const saved = JSON.parse(localStorage.getItem(key));
        const row = (id, owned, price, level = null) => ({ id, owned, price, level, hint: null });
        saved.buildTab = 'skills';
        saved.input.importUndo = { build: saved.input.build };
        saved.input.screenshotImport = { points: 200, selected: [200502], ignored: [],
          observations: [row(110681, true, null, 5), row(910311, false, 170), row(200033, true, null), row(200033, false, 50),
            row(200032, false, 140), row(200502, false, 120), row(200501, false, 240), row(200182, false, 90),
            row(200181, false, 200), row(201112, false, 100), row(201113, false, 360)] };
        localStorage.setItem(key, JSON.stringify(saved));
      }, storageKey);
      await page.reload();
      const shop = page.getByRole('region', { name: 'Skill shop' });
      const budget = shop.locator('.shop-budget');
      await budget.getByText('80 / 200 SP left').waitFor();
      check(await tab.getAttribute('aria-selected') === 'true' && await undo.isVisible(), 'Skills migrates to Build and saved Undo is visible');
      const buying = editor.getByRole('region', { name: 'Buying' });
      check(await buying.getByText('Go with the Flow', { exact: true }).count() === 1 &&
        await shop.locator('tr[data-bought=true]').getByText('Go with the Flow', { exact: true }).count() === 1, 'Buying preview and the purchased shop row agree');
      check(await shop.getByText('1 · 120 SP', { exact: true }).count() === 1 && await editor.getByText('Remove · 50 SP').count() === 1, 'Buying total and Owned debuff removal price are visible');
      await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
      await shop.getByRole('button', { name: 'Copy list' }).click();
      await shop.getByText('List copied', { exact: true }).waitFor();
      check(await page.evaluate(() => navigator.clipboard.readText()) === 'Go with the Flow — 120 SP', 'Copy list writes plain names and prices');
      await editor.scrollIntoViewIfNeeded();
      await scroll.evaluate(el => { el.scrollTop = 0; });
      const positions = () => page.evaluate(() => ['.build-attributes', '.shop-budget'].map(selector => document.querySelector(selector).getBoundingClientRect().top));
      const pinned = await positions();
      await shot(page, name('build-with-scan'));
      const shopScroll = shop.locator('.shop-scroll');
      await shopScroll.evaluate(el => { el.scrollTop = el.scrollHeight; });
      check(await shopScroll.evaluate(el => el.scrollTop > 0) && (await positions()).join(',') === pinned.join(','), 'Attributes and SP stay pinned when offers scroll');
      await editor.getByRole('button', { name: 'Open skill shop' }).click();
      check(await shop.evaluate(el => el === document.activeElement), 'Open skill shop focuses the main column');
      await shot(page, name('build-available'));
      await undo.click();
      check(await undo.count() === 0 && await budget.count() === 0, 'Undo restores the earlier build and removes its action');

      const support = page.getByRole('button', { name: 'Support', exact: true });
      check(await support.getAttribute('title') === 'Support UmaLytics on Ko-fi' &&
        await support.evaluate(el => el.nextElementSibling?.getAttribute('aria-label') === 'Settings'), 'Support is directly above Settings and has the Ko-fi tooltip');
      await support.click();
      check(await page.evaluate(() => window.__SHOT_CONTROL__.calls.some(call => call.command === 'plugin:opener|open_url' && call.args.url === 'https://ko-fi.com/kjuno')), 'Support opens exactly the Ko-fi account through native IPC');
      await support.hover();
      check(await support.getByRole('tooltip').isVisible(), 'The Support tooltip appears on hover');
      await shot(page, name('support-rail'));
      await page.close();
    }
  }
  if (importShopOnly) await importShopShots();
  else if (redesignOnly) await staminaRedesignShots();
  else if (importOnly) await importShots();
  else if (drawerOnly) await (await import('./shots-player-drawer.mjs')).runPlayerDrawerShots({ open, nav, shot, check });
  else if (updatesOnly) await (await import('./shots-updater.mjs')).runUpdateShots({ open, nav, shot, check });
  else if (blessingOnly) await (await import('./shots-blessing.mjs')).runBlessingShots({ open, nav, shot, check });
  else if (prepOnly) await runDesktopPrepShots({ open, nav, shot, check });
  else {
  if (!arenaOnly && !statesOnly && !dataOnly && !usabilityOnly) {
    await staminaRedesignShots();
    await importShots();
  }
  if (!staminaOnly && !arenaOnly && !dataOnly && !usabilityOnly) {
    const page = await open('lobby', 1280, 800);
    await page.waitForFunction(() => document.querySelectorAll('.arena-card[data-state=loaded]').length === 10);
    const initialLoads = await page.evaluate(() => window.__SHOT_CONTROL__.profileLoads);
    await page.evaluate(async () => {
      const c = window.__SHOT_CONTROL__, message = structuredClone(c.messages.at(-1));
      message.event.version = 1000;
      message.event.state.multiplayer.rankedQueueRoster[0].isCaptain = true;
      await c.emit('feed-message', message);
    });
    await page.locator('.team-1 .arena-card').first().getByLabel('Captain', { exact: true }).waitFor();
    await page.evaluate(async () => {
      const c = window.__SHOT_CONTROL__, message = structuredClone(c.messages.at(-1));
      message.event.version = 1001;
      const players = message.event.state.multiplayer.rankedQueueRoster;
      players[0].team = 'team2'; players[0].isCaptain = true; players[5].team = 'team1';
      await c.emit('feed-message', message);
    });
    await page.locator('.team-2 .arena-card').filter({ hasText: 'Replay Player 1' }).getByLabel('Captain', { exact: true }).waitFor();
    check(await page.locator('.team-1 .arena-card').filter({ hasText: 'Replay Player 6' }).count() === 1, 'Team changes update the displayed roster');
    const finalLoads = await page.evaluate(() => window.__SHOT_CONTROL__.profileLoads);
    console.log(`PROFILE_METADATA initial_loads=${initialLoads} final_loads=${finalLoads}`);
    check(finalLoads === initialLoads, 'Captain and team changes do not reload profiles');
    await shot(page, 'lobby-metadata-without-profile-reload');
    await page.close();
  }
  async function tooltipOnTop(owner, tooltipSelector, label) {
    await owner.page().mouse.move(owner.page().viewportSize().width - 8, 8);
    await owner.hover();
    const tooltip = owner.locator(tooltipSelector);
    await tooltip.waitFor({ state: 'visible' });
    await tooltip.evaluate(el => new Promise(resolve => { const tick = () => getComputedStyle(el).opacity === '1' ? resolve() : requestAnimationFrame(tick); tick(); }));
    check(await tooltip.evaluate(el => {
      const r = el.getBoundingClientRect();
      // Hit-test passive tooltips while preserving their normal click-through behaviour.
      const pointerEvents = el.style.pointerEvents;
      el.style.pointerEvents = 'auto';
      const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
      el.style.pointerEvents = pointerEvents;
      if (!el.contains(hit)) throw new Error(`Tooltip covered by ${hit?.outerHTML.slice(0, 300)} at ${r.x},${r.y}`);
      return true;
    }), label);
  }
  if (!staminaOnly && !statesOnly && !usabilityOnly) {
    const page = await open('badge-layout', 1000, 700);
    await page.waitForFunction(() => document.querySelectorAll('.arena-card[data-state=loaded]').length === 10);
    await page.locator('.arena-card .team-icon').first().waitFor();
    const card = page.locator('.arena-card').nth(2);
    const badges = card.locator('.chip');
    check(await badges.count() === 5, 'All five card badges use the shared row');
    check(await badges.first().innerText() === 'Top 10', 'Rank renders as a text chip');
    check(await badges.evaluateAll(els => new Set(els.map(el => Math.round(el.getBoundingClientRect().top))).size) === 2, 'Five badges occupy two rows');
    const aligned = await page.locator('.arena-card').evaluateAll(cards => {
      const counts = [0, 2, 4].map(i => cards[i].querySelectorAll('.chip').length);
      const offsets = [0, 2, 4].map(i => Math.round(cards[i].querySelector('.arena-stats').getBoundingClientRect().top - cards[i].getBoundingClientRect().top));
      return counts.join(',') === '1,5,0' && new Set(offsets).size === 1;
    });
    check(aligned, 'Stat strips align with zero, one and five badges');
    check(await page.locator('.arena-card').nth(0).locator('.discord-name-tooltip').count() === 0, 'No name tooltip without a Discord username');
    check(await page.locator('.arena-card').nth(1).locator('.discord-name-tooltip').count() === 0, 'No name tooltip for equal display and Discord names');
    await tooltipOnTop(card.locator('.discord-name'), '.discord-name-tooltip', 'Discord name tooltip paints above the card hit layer and badges');
    check(await card.locator('.arena-card-hit').getAttribute('aria-label') === 'Open details for Replay Player 3 (Discord: replay.racer)', 'Card button includes the Discord username');
    await shot(page, 'lobby-discord-tooltip-1000x700', true);
    await tooltipOnTop(card.locator('.team-icon'), '.team-icon-tooltip', 'Card team tooltip paints above badges');
    await shot(page, 'lobby-team-tooltip-1000x700', true);
    const oneTrick = page.locator('.arena-card').nth(1).getByLabel(/^One-trick:/);
    await tooltipOnTop(oneTrick, '.chip-tooltip', 'One-trick tooltip paints over the stat strip');
    check((await oneTrick.locator('.chip-tooltip').innerText()).includes('20 of 30'), 'One-trick tooltip includes real numbers');
    await shot(page, 'lobby-badge-rows-tooltip-1000x700', true);
    await page.mouse.move(992, 8);
    await card.locator('.discord-name').click();
    await page.locator('.arena-player-drawer').waitFor();
    check(await page.locator('.arena-player-drawer').count() === 1, 'Clicking the raised name still opens the drawer');
    await tooltipOnTop(page.locator('.drawer-identity .discord-name'), '.discord-name-tooltip', 'Drawer title shows Discord username');
    await page.getByText('Replay Champion', { exact: true }).waitFor();
    check((await page.locator('.drawer-badges > span').allTextContents()).join('|') === 'Top 10|High scoring|Established|MVP Menace|Deep pool', 'Drawer shows all five labels in notable badge order');
    check((await page.locator('.drawer-badges > span').evaluateAll(els => els.map(el => el.className))).join('|') === 'player-tag notable-tag rank|player-tag notable-tag scoring|player-tag notable-tag sample|player-tag notable-tag scoring|player-tag notable-tag style', 'Drawer chips use badge tones');
    await tooltipOnTop(page.locator('.drawer-identity .team-icon'), '.team-icon-tooltip', 'Drawer team tooltip paints over the stat strip');
    await shot(page, 'drawer-team-tooltip-1000x700', true);
    await page.mouse.move(992, 8);
    await page.getByRole('tab', { name: /^Matches/ }).click();
    await page.locator('.drawer-history .recent-match-code').first().waitFor();
    check(await page.locator('.drawer-placement').count() > 0 && await page.locator('.drawer-placement').evaluateAll(els => els.every(el => el.getClientRects().length === 1 && el.scrollWidth <= el.parentElement.clientWidth)), 'Placement fits on one line in the rating column');
    await shot(page, 'drawer-five-badges-1000x700');
    await page.keyboard.press('Escape');
    await tooltipOnTop(page.locator('.sidebar .nav-item').first(), '.rail-tooltip', 'Rail tooltip paints above the workspace');
    await nav(page, 'Players');
    await page.locator('.table-player').first().waitFor();
    await tooltipOnTop(page.locator('.table-player').filter({ hasText: 'Replay Player 3' }).locator('.discord-name'), '.discord-name-tooltip', 'Leaderboard names retain Discord usernames');
    await tooltipOnTop(page.locator('.leaderboard-player .team-icon').first(), '.team-icon-tooltip', 'Leaderboard team tooltip paints above adjacent rows');
    check(await page.locator('.page-header [aria-label="Stats scope"]').count() === 1, 'Players has the scope toggle');
    const openTooltips = () => page.evaluate(() => [...document.querySelectorAll('.discord-name-tooltip, .team-icon-tooltip, .rail-tooltip')]
      .filter(tip => !tip.closest('.arena-player-drawer') && getComputedStyle(tip).display !== 'none').length);
    for (const opener of [page.locator('.leaderboard-player .team-icon').first(), page.locator('.table-player').filter({ hasText: 'Replay Player 3' }).locator('.discord-name')]) {
      await opener.hover();
      await opener.click();
      await page.locator('.arena-player-drawer').waitFor();
      check(await openTooltips() === 0, 'Tooltips behind an open drawer close without moving the mouse');
      await page.getByRole('button', { name: 'Close details', exact: true }).click();
      await page.locator('.arena-player-drawer').waitFor({ state: 'detached' });
      await page.mouse.move(992, 8);
      check(await openTooltips() === 0, 'Closing the drawer with the mouse leaves no tooltip open');
    }
    const refresh = page.locator('.leaderboard-refresh');
    check(await refresh.isDisabled() && /^Refresh in \d+s$/.test(await refresh.innerText()), 'Refresh shows its cooldown instead of looking broken');
    await page.clock.install();
    await page.clock.fastForward(61_000);
    await page.waitForFunction(() => document.querySelector('.leaderboard-refresh')?.textContent === 'Refresh');
    const leaderboardCalls = () => page.evaluate(() => window.__SHOT_CONTROL__.calls.filter(call => JSON.stringify(call.args ?? '').includes('/api/leaderboard?')).length);
    const before = await leaderboardCalls();
    await refresh.click();
    await page.waitForFunction(() => /^Refresh in \d+s$/.test(document.querySelector('.leaderboard-refresh')?.textContent ?? ''));
    check(await leaderboardCalls() === before + 1, 'Refresh bypasses the shared response cache');
    await page.mouse.move(992, 8);
    await page.getByRole('button', { name: 'Replay Player 3', exact: true }).click();
    await page.waitForFunction(() => document.querySelector('.drawer-stat-band')?.textContent.includes('12–8'));
    await page.locator('.arena-player-drawer').getByRole('button', { name: 'All-time', exact: true }).click();
    await page.waitForFunction(() => document.querySelector('.drawer-stat-band')?.textContent.includes('32–28'));
    check(await page.getByRole('heading', { name: 'Season leaderboard', exact: true }).count() === 1, 'Leaderboard remains labelled Season leaderboard');
    await page.getByRole('tab', { name: /^Matches/ }).click();
    await page.locator('.drawer-history .recent-match-code').first().waitFor();
    await shot(page, 'players-scope-drawer-1000x700');
    await page.locator('.drawer-history .recent-match-code').first().click();
    await page.getByRole('group', { name: 'Match view' }).getByRole('button', { name: 'Lobby', exact: true }).click();
    await page.waitForFunction(() => document.querySelectorAll('.arena-card[data-state=loaded]').length === 10);
    await tooltipOnTop(page.locator('.arena-card').nth(2).locator('.discord-name'), '.discord-name-tooltip', 'History cards retain Discord usernames');
    await shot(page, 'history-discord-tooltip-1000x700', true);
    await page.close();
  }
  for (const [width, height] of (statesOnly || usabilityOnly) ? [] : [[1280, 800], [1000, 700]]) {
    const page = await open('lobby', width, height);
    if (!staminaOnly) {
    check(await page.locator('.player-list .player-row').count() === 10, 'Ten replay players');
    check(await page.locator('.arena-card.top10').count() === 5 && await page.locator('.arena-card.top25').count() === 5, 'Gold Top 10 and silver Top 25 cards use actual leaderboard rank');
    await shot(page, `lobby-${width}x${height}`);
    await page.getByRole('button', { name: 'All-time', exact: true }).click();
    await page.waitForFunction(() => document.querySelectorAll('.compact-scouting-grid').length === 10 && [...document.querySelectorAll('.compact-scouting-grid')].every((stats, i) => stats.textContent.includes(i === 2 ? '32-28' : '30-24')));
    check((await page.locator('.compact-scouting-grid').first().innerText()).includes('56%'), 'Win rate converts the core fraction to a percentage');
    await page.getByRole('button', { name: 'Open details for Replay Player 1', exact: true }).click();
    await page.getByText('Replay Champion', { exact: true }).waitFor();
    check(await page.locator('.player-drawer .iconbtn').evaluate(button => button.getBoundingClientRect().width === 40), 'Drawer close button uses shared styling');
    await page.getByRole('tab', { name: /^Matches/ }).click();
    await page.locator('.drawer-history .recent-match-code').first().waitFor();
    check(await page.locator('.drawer-history .recent-match-code').count() === 8, 'Drawer loads eight history rows');
    check(await page.locator('.drawer-badges').getByText('Podium regular', { exact: true }).isVisible(), 'Drawer badges use full labels');
    await shot(page, `drawer-${width}x${height}`);
    check(await page.locator('.arena-player-drawer').evaluate(el => el.getBoundingClientRect().width === 600), 'Drawer is 600 CSS pixels');
    const pagerTop = await page.locator('.data-pager').evaluate(el => el.getBoundingClientRect().top);
    await page.getByRole('button', { name: 'Page 4', exact: true }).click();
    await page.waitForFunction(() => document.querySelectorAll('.drawer-history .recent-match-code').length === 1);
    check(await page.locator('.drawer-history .recent-match-code').count() === 1, 'History page 4 has the remaining match');
    check(await page.locator('.data-pager').evaluate(el => el.getBoundingClientRect().top) === pagerTop, 'Pager stays fixed on a short history page');
    await shot(page, `drawer-page2-${width}x${height}`);
    await page.getByRole('button', { name: 'Page 1', exact: true }).click();
    await page.getByRole('tab', { name: /^Umas/ }).click();
    await page.getByRole('button', { name: 'Show all', exact: true }).click();
    check(await page.locator('[aria-label="Player Uma stats"] tbody tr').count() === 4, 'Low-game Uma toggle reveals the fourth Uma');
    await shot(page, `drawer-low-games-${width}x${height}`);
    await page.getByRole('button', { name: 'Hide', exact: true }).click();
    await page.keyboard.press('Escape');
    await nav(page, 'Draft');
    check(await page.locator('.draft-columns > *').count() === 3, 'Full draft has team / races / team panels');
    await shot(page, `draft-mid-${width}x${height}`);
    await page.getByRole('button', { name: 'Players', exact: true }).click();
    await page.getByRole('group', { name: 'Stats scope', exact: true }).getByRole('button', { name: 'Season', exact: true }).click();
    await page.locator('.table-player').first().waitFor();
    check(await page.locator('.table-player').count() === 20, 'Players paginates the leaderboard');
    await shot(page, `players-${width}x${height}`);
    await page.getByRole('searchbox', { name: 'Search players' }).fill('Replay Player');
    check(await page.locator('.table-player').count() === 10, 'Search filters leaderboard rows');
    await shot(page, `players-search-${width}x${height}`);
    await page.getByRole('searchbox', { name: 'Search players' }).fill('Directory fixture');
    await page.getByRole('button', { name: 'Search all players', exact: true }).click();
    await page.locator('.data-empty').getByRole('button', { name: 'Replay Player 1', exact: true }).click();
    await page.getByText('Replay Champion', { exact: true }).waitFor();
    await page.waitForFunction(() => document.querySelector('.player-drawer .drawer-stat-band')?.textContent.includes('212–119'));
    check((await page.locator('.player-drawer .drawer-stat-band').innerText()).includes('212–119'), 'Season leaderboard drawer uses season stats');
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'History', exact: true }).click();
    await shot(page, `history-list-${width}x${height}`);
    await page.getByRole('textbox', { name: 'Match code or URL' }).fill('ABC123');
    await page.getByRole('button', { name: 'Load', exact: true }).click();
    await page.locator('[aria-label="History"] .draft-scene').waitFor();
    check(await page.locator('[aria-label="History"] .arena-race:not(.pending)').count() === 2, 'History displays the saved races');
    await shot(page, `history-match-${width}x${height}`);
    await page.getByRole('group', { name: 'Match view' }).getByRole('button', { name: 'Lobby', exact: true }).click();
    await page.waitForFunction(() => document.querySelectorAll('[aria-label="History"] .top-umas-rows li').length === 30);
    check(await page.locator('[aria-label="History"] .arena-card').evaluateAll(cards => new Set(cards.map(c => Math.round(c.getBoundingClientRect().height))).size) === 1, 'Historical Arena player cards have equal heights');
    await shot(page, `history-lobby-${width}x${height}`);
    await page.getByRole('group', { name: 'Match view' }).getByRole('button', { name: 'Umas', exact: true }).click();
    await shot(page, `history-umas-${width}x${height}`);
    await page.getByRole('button', { name: '← Matches', exact: true }).click();
    check(await page.locator('[aria-label="Recently opened matches"] tbody tr').count() === 1, 'Successful lookup remembers a display-only local label');
    await shot(page, `history-recent-${width}x${height}`);
    await page.reload();
    await page.getByRole('button', { name: 'ABC123', exact: true }).waitFor();
    check(await page.locator('[aria-label="Recently opened matches"] tbody tr').count() === 1, 'Recently opened persists across reload');
    await page.getByRole('button', { name: 'Clear recently opened', exact: true }).click();
    check(await page.locator('[aria-label="Recently opened matches"] tbody tr').count() === 0, 'Recently opened is clearable');
    await nav(page, 'Umas');
    await page.locator('.arena-uma-catalog button').first().waitFor();
    await shot(page, `umas-${width}x${height}`);
    await page.locator('.sidebar').getByRole('button', { name: 'Settings', exact: true }).click();
    await page.getByText('Found', { exact: true }).waitFor();
    await shot(page, `settings-${width}x${height}`);
    await page.locator('.content').evaluate(el => { el.scrollTop = el.scrollHeight; });
    check(await page.locator('#settings-about b').first().innerText() === 'UmaLytics 0.1.0' && await page.locator('#settings-about .about-credits li').count() === 4, 'About shows the app version and bundled data credits');
    await shot(page, `settings-about-${width}x${height}`);
    await page.locator('.content').evaluate(el => { el.scrollTop = 0; });
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
    await page.getByRole('button', { name: 'Copy diagnostics', exact: true }).click();
    await page.getByText('Diagnostics copied', { exact: true }).waitFor();
    check(!/100000000000000|CAS7R1|token|discord/i.test(await page.evaluate(() => navigator.clipboard.readText())), 'Settings diagnostics use the counts-only port screen payload');
    await page.getByRole('group', { name: 'Default stats scope' }).getByRole('button', { name: 'All-time', exact: true }).click();
    await page.getByRole('spinbutton', { name: 'Compact switch width' }).fill('610');
    await page.getByRole('spinbutton', { name: 'Compact switch width' }).press('Enter');
    for (const size of ['Small', 'Large', 'Default']) {
      await page.getByRole('group', { name: 'UI size' }).getByRole('button', { name: size, exact: true }).click();
      await shot(page, `settings-${size.toLowerCase()}-${width}x${height}`);
      if (size === 'Large') {
        await nav(page, 'Lobby');
        await shot(page, `lobby-large-${width}x${height}`);
        await page.getByRole('button', { name: 'Open details for Replay Player 1', exact: true }).click();
        await page.getByRole('tab', { name: /^Matches/ }).click();
    await page.locator('.drawer-history .recent-match-code').first().waitFor();
        await shot(page, `drawer-large-${width}x${height}`);
        await page.keyboard.press('Escape');
        await page.locator('.sidebar').getByRole('button', { name: 'Settings', exact: true }).click();
      }
    }
    await page.reload();
    check(await page.getByRole('spinbutton', { name: 'Compact switch width' }).inputValue() === '610', 'Compact threshold persists');
    check(await page.getByRole('group', { name: 'Default stats scope' }).getByRole('button', { name: 'All-time', exact: true }).getAttribute('aria-pressed') === 'true', 'Default stats scope persists');
    await nav(page, 'Lobby');
    check(await page.getByRole('group', { name: 'Stats scope', exact: true }).getByRole('button', { name: 'All-time', exact: true }).getAttribute('aria-pressed') === 'true', 'Saved default initializes the session scope');
    await page.getByRole('group', { name: 'Stats scope', exact: true }).getByRole('button', { name: 'Season', exact: true }).click();
    check(await page.evaluate(() => JSON.parse(localStorage.getItem('shots:shell.json:shell')).defaultScope === 'allTime'), 'Header scope changes do not write the preference');
    await nav(page, 'Settings');
    await page.getByRole('spinbutton', { name: 'Compact switch width' }).fill('760');
    await page.getByRole('spinbutton', { name: 'Compact switch width' }).press('Enter');
    await page.getByRole('group', { name: 'Default stats scope' }).getByRole('button', { name: 'Season', exact: true }).click();
    }
    if (!arenaOnly && !dataOnly) {
    await page.getByRole('button', { name: 'Stamina', exact: true }).click();
    await shot(page, `stamina-empty-${width}x${height}`);
    check(await page.getByRole('button', { name: 'Race settings', exact: true }).count() === 0, 'Toolbar gear removed');
    await page.getByRole('button', { name: 'Assessment', exact: true }).click();
    const staminaField = page.getByRole('spinbutton', { name: 'Stamina', exact: true });
    const previousStamina = await staminaField.inputValue();
    await staminaField.fill('');
    check(await staminaField.inputValue() === '', 'Stamina stays empty while editing');
    await staminaField.pressSequentially('1200');
    await staminaField.press('Enter');
    check(await staminaField.inputValue() === '1200', 'Clear then type 1200 commits 1200');
    await page.waitForFunction(() => JSON.parse(localStorage.getItem('shots:stamina.json:last-inputs-v1'))?.input.build.stats.stamina === 1200);
    await staminaField.fill('');
    await staminaField.blur();
    check(await staminaField.inputValue() === '1200', 'Clear then blur restores the last committed value');
    await staminaField.fill('2001');
    await staminaField.press('Enter');
    check(await staminaField.inputValue() === '1200', 'Enter restores the last valid value for an invalid draft');
    await staminaField.fill(previousStamina);
    await staminaField.blur();
    await page.getByRole('button', { name: 'Race', exact: true }).click();
    check(await page.getByRole('group', { name: 'Track', exact: true }).getByRole('button').count() === 14, 'All 14 tracks');
    await page.getByRole('group', { name: 'Track', exact: true }).getByRole('button', { name: 'Hanshin', exact: true }).click();
    await page.getByRole('group', { name: 'Race', exact: true }).getByRole('button', { name: '3200 · Turf · Outer to Inner', exact: true }).click();
    await page.getByRole('button', { name: /^Run (check|\d+ races)$/ }).click();
    await page.locator('.stamina-headline').waitFor();
    check(!(await page.locator('.run-details').getAttribute('open')), 'Run details are collapsed by default');
    check(await page.locator('.stale-notice').count() === 0, 'Reordered engine input keys do not mark an unchanged result stale');
    check(await page.locator('.result-table').count() === 0, 'Table view is not selected by default');
    check((await page.locator('.stamina-headline').innerText()).includes('1,070'), 'Headline uses the joint threshold');
    check(await page.locator('.stamina-toolbar .run').evaluate(el => parseFloat(getComputedStyle(el).paddingLeft) >= 12), 'Run button keeps its padding');
    await shot(page, `stamina-toolbar-${width}x${height}`);
    await shot(page, `stamina-results-${width}x${height}`);
    const resultTop = await page.locator('.stamina-headline').evaluate(el => el.getBoundingClientRect().top);
    await page.getByRole('complementary', { name: 'Build editor', exact: true }).getByRole('tab', { name: 'Build', exact: true }).click();
    check(await page.locator('.stamina-workspace').evaluate(el => el.querySelector('.stamina-results').getBoundingClientRect().right <= el.querySelector('.build-drawer').getBoundingClientRect().left), 'Dock sits beside results without covering them');
    check(await page.locator('.stamina-headline').evaluate(el => el.getBoundingClientRect().top) === resultTop, 'Opening the dock keeps the results top stable');
    await shot(page, `stamina-results-panel-${width}x${height}`);
    await page.setViewportSize({ width: width === 1000 ? 1280 : 1000, height });
    check(await page.locator('.stamina-workspace').evaluate(el => el.scrollWidth <= el.clientWidth), 'Open dock reflows on resize');
    await page.setViewportSize({ width, height });
    await page.keyboard.press('Escape');
    for (const [name, file] of [['Race', 'race'], ['Ground condition', 'ground'], ['Weather', 'weather'], ['Season', 'season']]) {
      await page.getByRole('button', { name, exact: true }).click();
      await shot(page, `stamina-popover-${file}-${width}x${height}`);
      await page.keyboard.press('Escape');
      check(await page.getByRole('button', { name, exact: true }).evaluate(el => el === document.activeElement), `${name} restores focus`);
    }
    await page.getByRole('tab', { name: 'Race', exact: true }).click();
    const field = page.getByRole('group', { name: 'Field', exact: true });
    check(await field.getByRole('button', { name: 'Average lobby', exact: true }).getAttribute('aria-pressed') === 'true', 'Average remains the default field');
    await field.getByRole('button', { name: 'Mirror', exact: true }).click();
    for (const [label, enabled] of [['Assume skills activate', true], ['Rushed', true], ['Spot Struggle', true], ['Dueling', true], ['Lane movement', true]]) {
      check(await page.getByRole('checkbox', { name: label, exact: true }).isChecked() === enabled, `${label} default`);
      await page.getByRole('checkbox', { name: label, exact: true }).setChecked(!enabled);
    }
    await page.getByRole('combobox', { name: 'Mood', exact: true }).selectOption('4');
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Ground condition', exact: true }).click();
    await page.getByRole('group', { name: 'Ground', exact: true }).getByRole('button', { name: 'Heavy', exact: true }).click();
    await page.getByRole('button', { name: 'Weather', exact: true }).click();
    await page.getByRole('group', { name: 'Weather', exact: true }).getByRole('button', { name: 'Rainy', exact: true }).click();
    await page.getByRole('button', { name: 'Season', exact: true }).click();
    await page.getByRole('group', { name: 'Season', exact: true }).getByRole('button', { name: 'Summer', exact: true }).click();
    await page.getByRole('complementary', { name: 'Build editor', exact: true }).getByRole('tab', { name: 'Build', exact: true }).click();
    const build = page.getByRole('complementary', { name: 'Build editor', exact: true });
    await build.getByRole('tab', { name: 'Race', exact: true }).click();
    check(await build.getByRole('combobox', { name: 'Mood', exact: true }).inputValue() === '4', 'Mood shared by advanced settings and build');
    await build.getByRole('tab', { name: 'Build', exact: true }).click();
    check(await build.locator('.aptitude-grid select[aria-label$="aptitude"]').count() === 10, 'All distance, surface, and strategy aptitudes exposed');
    check(await build.locator('.aptitude-grid select[aria-label$="aptitude"]').evaluateAll(els => els.every(el => el.value === '7')), 'All aptitudes default A');
    await build.getByRole('spinbutton', { name: 'Speed', exact: true }).fill('1600');
    await build.getByRole('spinbutton', { name: 'Stamina', exact: true }).fill('1120');
    await build.getByRole('spinbutton', { name: 'Power', exact: true }).fill('1200');
    await build.getByRole('spinbutton', { name: 'Wit', exact: true }).fill('1200');
    await build.getByRole('combobox', { name: 'Long aptitude', exact: true }).selectOption('8');
    await build.getByRole('group', { name: 'Strategy', exact: true }).getByRole('button', { name: 'Front', exact: true }).click();
    await shot(page, `stamina-build-${width}x${height}`);
    await build.getByRole('tab', { name: 'Build', exact: true }).click();
    check((await page.locator('.stale-notice').innerText()).includes('Inputs changed'), 'Edits mark the old result stale');
    await build.getByRole('button', { name: 'Add any skill', exact: true }).click();
    const search = build.getByRole('combobox', { name: 'Search skills', exact: true });
    await search.fill('rply rcvy');
    check(await build.getByRole('listbox', { name: 'Matching skills' }).getByRole('option').count() === 2, 'Type-ahead fuzzy subsequence match');
    await search.scrollIntoViewIfNeeded();
    await shot(page, `stamina-skill-search-${width}x${height}`);
    await search.press('Enter');
    check(await build.locator('.build-skill-row').count() === 1, 'Enter adds the skill to Owned');
    check(await build.locator('.skill-level').count() === 0, 'Nonunique skill has no level control');
    if (fixtureIcon) {
      await build.locator('.build-skill-row img').evaluate(img => img.decode());
      check(await build.locator('.build-skill-row img').evaluate(img => img.naturalWidth > 0), 'External local icon loads');
    }
    await build.getByRole('tab', { name: 'Build', exact: true }).click();
    const umaTrigger = build.locator('.stamina-uma-trigger');
    const umaPicker = page.getByRole('dialog', { name: 'Choose Uma' });
    const umaSearch = umaPicker.getByRole('searchbox', { name: 'Search Umas', exact: true });
    const baseAptitudes = build.getByRole('button', { name: 'Use base aptitudes', exact: true });
    const inesLevel = build.getByRole('combobox', { name: 'Fresh☆Parlor level', exact: true });
    const umaShot = async state => {
      await build.locator('.build-body').evaluate(el => { el.scrollTop = 0; });
      await shot(page, `stamina-uma-${state}-${width}x${height}`);
    };
    await umaTrigger.click();
    await umaSearch.fill('ins fjn');
    check(await umaPicker.getByRole('button', { name: 'Ines Fujin [Melt Your Heart]', exact: true }).count() === 1, 'Uma search accepts a fuzzy subsequence');
    await umaShot('search');
    await umaSearch.press('Enter');
    check(await build.getByRole('combobox', { name: 'Long aptitude', exact: true }).inputValue() === '8', 'Selecting an Uma leaves aptitudes alone');
    await umaShot('selected');
    await build.getByRole('tab', { name: 'Build', exact: true }).click();
    check(await inesLevel.inputValue() === '4', 'An Uma starts with unique level 4');
    await build.getByRole('tab', { name: 'Build', exact: true }).click();
    await baseAptitudes.click();
    check(await build.getByRole('combobox', { name: 'Long aptitude', exact: true }).inputValue() === '5', 'Base distance aptitude applied');
    check(await build.getByRole('combobox', { name: 'Pace aptitude', exact: true }).inputValue() === '5', 'Base strategy aptitude applied');
    check(await build.getByRole('combobox', { name: 'Dirt aptitude', exact: true }).inputValue() === '1', 'Base ground aptitude applied');
    await umaShot('base-aptitudes');
    await umaTrigger.click();
    await umaPicker.getByRole('button', { name: 'No Uma', exact: true }).click();
    check(await baseAptitudes.isDisabled(), 'No Uma disables base aptitudes');
    await build.getByRole('tab', { name: 'Build', exact: true }).click();
    check(await inesLevel.count() === 0, 'No Uma clears the unique');
    await build.getByRole('tab', { name: 'Build', exact: true }).click();
    await umaShot('none');
    await umaTrigger.click();
    await umaSearch.fill('clippety');
    await umaSearch.press('Enter');
    await umaShot('long-name');
    await umaTrigger.click();
    await umaSearch.fill('Melt Your Heart');
    await umaSearch.press('Enter');
    await build.getByRole('combobox', { name: 'Long aptitude', exact: true }).selectOption('8');
    await build.getByRole('tab', { name: 'Build', exact: true }).click();
    await inesLevel.selectOption('6');
    check(await build.locator('.skill-level').count() === 1, 'Only unique has a level control');
    await build.getByRole('button', { name: 'Add any skill', exact: true }).click();
    await search.fill('Straightaways ◎'); check(await build.getByRole('listbox', { name: 'Matching skills' }).getByRole('option').count() === 1, 'Double circle skill visible without source metadata');
    await build.getByRole('listbox', { name: 'Matching skills' }).getByRole('option').click();
    await shot(page, `stamina-skills-${width}x${height}`);
    await build.getByRole('button', { name: 'Remove skill 1', exact: true }).click();
    await build.getByRole('button', { name: 'Add any skill', exact: true }).click();
    check((await build.getByRole('listbox', { name: 'Matching skills' }).getByRole('option').first().innerText()).includes('Replay Recovery'), 'Recent skill first after removal');
    await search.press('Enter');
    await page.keyboard.press('Escape');
    check(await page.getByRole('complementary', { name: 'Build editor', exact: true }).isVisible(), 'Escape keeps the build panel expanded');
    check(await page.locator('.build-rail').count() === 0, 'Build editor stays open');
    await page.setViewportSize({ width: 780, height: 700 });
    check(await build.evaluate(el => el.getBoundingClientRect().top >= document.querySelector('.stamina-results').getBoundingClientRect().bottom), 'Narrow full mode stacks the build editor');
    await page.getByRole('tab', { name: 'Race', exact: true }).click();
    check(await build.getByRole('tab', { name: 'Race', exact: true }).getAttribute('aria-selected') === 'true', 'Race settings are reachable in the stacked editor');
    check(await build.getByRole('tab', { name: 'Race', exact: true }).evaluate(el => el === document.activeElement), 'Selecting Race settings focuses the tab');
    await page.setViewportSize({ width, height });
    await page.locator('.content').evaluate(el => { el.scrollTop = 0; });
    await page.getByRole('button', { name: /^Run (check|\d+ races)$/ }).click();
    await page.waitForFunction(() => document.querySelector('.stamina-headline.insufficient'));
    await page.getByRole('tab', { name: 'Race', exact: true }).click();
    await page.getByRole('checkbox', { name: 'Assume skills activate', exact: true }).check();
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: /^Run (check|\d+ races)$/ }).click();
    await page.waitForFunction(() => document.querySelector('.stamina-headline.sufficient'));
    await page.getByText('Run details', { exact: true }).click();
    await page.getByRole('group', { name: 'Run details view' }).getByRole('button', { name: 'Chart', exact: true }).click();
    check(await page.locator('.joint-curve').count() === 1, 'Curve includes joint outcomes');
    await page.getByRole('group', { name: 'Run details view' }).getByRole('button', { name: 'Summary', exact: true }).click();
    check((await page.locator('.heal-contributions').innerText()).includes('Replay Recovery'), 'Heal contribution names included');
    await shot(page, `stamina-heal-${width}x${height}`);
    check(!(await page.locator('.heal-contributions').innerText()).includes('fires'), 'Full activation uses the plain heal amount');
    const fullHeal = await page.locator('.heal-contributions strong').first().innerText();
    for (const [rate, state, text] of [[0.5, 'partial', 'fires in 50% of races'], [0, 'never', 'Never fires in this race']]) {
      await page.evaluate(rate => { window.__SHOT_CONTROL__.healRate = rate; }, rate);
      await page.getByRole('button', { name: /^Run (check|\d+ races)$/ }).click();
      await page.locator('.heal-contributions').getByText(text, { exact: false }).first().waitFor();
      check(await page.locator('.heal-contributions strong').first().innerText() !== fullHeal, `${state} activation reduces the heal amount`);
      if (rate === 0) {
        check(await page.locator('.heal-contributions strong').first().innerText() === '+0', 'Never fires contributes zero');
        check(await page.locator('.heal-inactive').count() > 0, 'Never fires is greyed');
        check(await page.locator('.heal-inactive').first().evaluate(el => {
          const expected = getComputedStyle(document.documentElement).getPropertyValue('--text-muted').trim();
          const probe = document.createElement('span'); probe.style.color = expected; el.append(probe);
          const muted = getComputedStyle(probe).color; probe.remove();
          return getComputedStyle(el).color === muted && getComputedStyle(el.querySelector('strong')).color === muted;
        }), 'Never fires text and amount use the muted color');
      }
      await shot(page, `stamina-heal-${state}-${width}x${height}`);
    }
    await page.evaluate(() => { window.__SHOT_CONTROL__.healRate = 1; });
    await page.getByRole('button', { name: /^Run (check|\d+ races)$/ }).click();
    await page.waitForFunction(() => !document.querySelector('.heal-contributions').textContent.includes('fires'));
    await page.getByRole('complementary', { name: 'Build editor', exact: true }).getByRole('tab', { name: 'Build', exact: true }).click();
    await shot(page, `stamina-results-panel-populated-${width}x${height}`);
    await page.keyboard.press('Escape');
    await page.getByRole('group', { name: 'Run details view' }).getByRole('button', { name: 'Table', exact: true }).click();
    check(await page.locator('.result-table tbody tr').count() === 18, 'Table contains all 17 curve samples and off-grid current');
    await page.locator('.result-table').evaluate(el => el.scrollIntoView({ block: 'start' }));
    await shot(page, `stamina-table-${width}x${height}`);
    await page.getByRole('group', { name: 'Run details view' }).getByRole('button', { name: 'Summary', exact: true }).click();
    await page.getByRole('tab', { name: 'Race', exact: true }).click();
    await page.getByRole('checkbox', { name: 'Assume skills activate', exact: true }).uncheck();
    await page.keyboard.press('Escape');
    await page.getByRole('complementary', { name: 'Build editor', exact: true }).getByRole('tab', { name: 'Build', exact: true }).click();
    await page.evaluate(() => { window.__SHOT_CONTROL__.slow = true; });
    await page.getByRole('button', { name: /^Run (check|\d+ races)$/ }).click();
    await page.getByText('Mapping the curve', { exact: true }).waitFor();
    check(await build.getByRole('spinbutton', { name: 'Stamina', exact: true }).isDisabled(), 'Build inputs are locked during a run');
    check(await build.getByRole('tab', { name: 'Presets', exact: true }).isDisabled(), 'Preset tab locked during a run');
    check(await page.getByRole('button', { name: 'Cancel', exact: true }).isEnabled(), 'Toolbar Cancel remains available');
    await shot(page, `stamina-progress-${width}x${height}`);
    await page.evaluate(async () => {
      const { calls, emit } = window.__SHOT_CONTROL__;
      const request_id = calls.filter(c => c.command === 'stamina_check').at(-1).args.input.request_id;
      await emit('stamina-progress', { request_id, stage: 'refining', percent: 65, completed: 544, total: 1000 });
      await emit('stamina-progress', { request_id, stage: 'mapping', percent: 30, completed: 400, total: 2000 });
      await emit('stamina-progress', { request_id: 'old-request', stage: 'done', percent: 100 });
    });
    await page.getByText('Refining thresholds', { exact: true }).waitFor();
    check(await page.getByRole('progressbar').getAttribute('value') === '65', 'Out-of-order events never move bar backwards; stale requests ignored');
    await shot(page, `stamina-refining-${width}x${height}`);
    await page.getByRole('button', { name: 'Cancel', exact: true }).click();
    await page.getByText('Simulation cancelled.', { exact: true }).waitFor();
    check(await page.getByRole('button', { name: /^Run (check|\d+ races)$/ }).isEnabled(), 'Cancellation restores Run');
    await shot(page, `stamina-cancelled-${width}x${height}`);
    await page.waitForFunction(() => JSON.parse(localStorage.getItem('shots:stamina.json:last-inputs-v1'))?.input.build.stats.stamina === 1120);
    await page.reload();
    await page.getByRole('complementary', { name: 'Build editor', exact: true }).getByRole('tab', { name: 'Build', exact: true }).click();
    check(await build.getByRole('spinbutton', { name: 'Stamina', exact: true }).inputValue() === '1120', 'Stats restored');
    check(await build.getByRole('combobox', { name: 'Long aptitude', exact: true }).inputValue() === '8', 'Aptitudes restored');
    check((await umaTrigger.innerText()).includes('Ines Fujin'), 'Uma');
    await build.getByRole('tab', { name: 'Build', exact: true }).click();
    check(await inesLevel.inputValue() === '6', 'Unique level stays at 6');
    check(await build.getByRole('checkbox', { name: 'Show all regions', exact: true }).count() === 0, 'Region filter removed');
    check((await page.getByRole('button', { name: 'Race', exact: true }).innerText()).includes('Hanshin 3200'), 'Race restored');
    for (const name of ['Heavy', 'Rainy', 'Summer']) check((await page.locator('.condition-chips').innerText()).includes(name), `${name} condition restored`);
    await page.getByRole('tab', { name: 'Race', exact: true }).click();
    check(await field.getByRole('button', { name: 'Mirror', exact: true }).getAttribute('aria-pressed') === 'true', 'Field restored');
    check(!(await page.getByRole('checkbox', { name: 'Assume skills activate', exact: true }).isChecked()), 'Engine settings restored');
    check(await page.getByRole('combobox', { name: 'Mood', exact: true }).inputValue() === '4', 'Mood restored');
    await page.keyboard.press('Escape');
    // Round 2b: independent inputs, presets, targets and a real feed-shaped draft fixture.
    await page.getByRole('tab', { name: 'Race', exact: true }).click();
    await page.getByRole('group', { name: 'Target', exact: true }).getByRole('button', { name: '95%', exact: true }).click();
    await shot(page, 'stamina-target-95-' + width + 'x' + height);
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: /^Run (check|\d+ races)$/ }).click();
    await page.getByText('Hanshin 3200 · 95% target', { exact: true }).waitFor();
    if (await page.locator('.run-details').getAttribute('open') === null) await page.getByText('Run details', { exact: true }).click();
    await page.getByRole('group', { name: 'Run details view' }).getByRole('button', { name: 'Chart', exact: true }).click();
    check((await page.locator('.chart-heading').innerText()).includes('95%'), 'Chart target follows setting');
    await page.getByRole('complementary', { name: 'Build editor', exact: true }).getByRole('tab', { name: 'Build', exact: true }).click();
    await build.getByRole('tab', { name: 'Presets', exact: true }).click();
    await build.getByRole('textbox', { name: 'Preset name', exact: true }).fill('Long draft');
    await build.getByRole('button', { name: 'Save current build', exact: true }).click();
    await build.getByRole('button', { name: 'Rename', exact: true }).click();
    await build.getByRole('textbox', { name: 'New preset name', exact: true }).fill('Saved front');
    await build.getByRole('button', { name: 'Save name', exact: true }).click();
    await build.getByRole('button', { name: 'Duplicate', exact: true }).click();
    const copy = build.locator('.saved-build').filter({ hasText: 'Saved front (copy)' });
    await copy.getByRole('button', { name: 'Delete', exact: true }).click();
    check(await copy.getByRole('button', { name: 'Keep preset', exact: true }).isVisible(), 'Delete requires confirmation');
    await copy.getByRole('button', { name: 'Confirm delete', exact: true }).click();
    check(await build.locator('.saved-build').count() === 1, 'Duplicate and confirmed delete');
    await build.locator('.build-body').evaluate(el => { el.scrollTop = 0; });
    check((await build.locator('.ballpark-load button').allTextContents()).join('|') === 'Front|Pace|Late|End|Runaway', 'Ballpark labels are short role names');
    check(await build.locator('.ballpark-load button').evaluateAll(buttons => new Set(buttons.map(b => Math.round(b.getBoundingClientRect().top))).size) === 1, 'Ballpark buttons fit one row');
    await shot(page, 'stamina-presets-' + width + 'x' + height);
    await build.getByRole('button', { name: 'Edit Front kit', exact: true }).click();
    await build.getByRole('button', { name: 'Remove skill 200531', exact: true }).click();
    const kit = build.locator('.kit-editor');
    await kit.getByRole('button', { name: '+ Add skill', exact: true }).click();
    await kit.getByRole('combobox', { name: 'Search skills', exact: true }).fill('Straightaways ◎');
    await kit.getByRole('option', { name: 'Front Runner Straightaways ◎' }).click();
    await kit.getByRole('heading').scrollIntoViewIfNeeded();
    await shot(page, 'stamina-kit-editor-' + width + 'x' + height);
    await build.getByRole('button', { name: 'Load ballpark Front build', exact: true }).click();
    check(await build.getByRole('spinbutton', { name: 'Speed', exact: true }).inputValue() === '1500', 'Grandmasters ballpark Speed');
    check(await build.getByRole('spinbutton', { name: 'Guts', exact: true }).inputValue() === '800', 'Grandmasters ballpark Guts');
    check(await build.getByRole('spinbutton', { name: 'Stamina', exact: true }).inputValue() === '1120', 'Ballpark keeps stamina');
    check((await umaTrigger.innerText()).includes('Ines Fujin'), 'Ballpark keeps the Uma');
    await build.getByRole('tab', { name: 'Build', exact: true }).click();
    check(await inesLevel.inputValue() === '6', 'Unique level stays at 6');
    check(await build.getByRole('button', { name: 'Remove skill 201241', exact: true }).count() === 1, 'Ballpark applies edited role kit');
    await shot(page, 'stamina-ballpark-' + width + 'x' + height);
    await build.getByRole('tab', { name: 'Presets', exact: true }).click();
    await build.getByRole('button', { name: 'Load ballpark Runaway build', exact: true }).click();
    check(await build.getByRole('group', { name: 'Strategy', exact: true }).getByRole('button', { name: 'Runaway', exact: true }).getAttribute('aria-pressed') === 'true', 'Runaway strategy derived from skill');
    await build.getByRole('tab', { name: 'Build', exact: true }).click();
    check(await build.getByRole('button', { name: 'Remove skill 202051', exact: true }).count() === 1, 'Runaway skill included');
    await shot(page, 'stamina-runaway-' + width + 'x' + height);
    await build.getByRole('button', { name: 'Add any skill', exact: true }).click();
    await search.fill('Straightaways ◎');
    await search.scrollIntoViewIfNeeded();
    await shot(page, 'stamina-double-circle-' + width + 'x' + height);
    await page.keyboard.press('Escape');
    await build.getByRole('tab', { name: 'Presets', exact: true }).click();
    await build.getByRole('button', { name: 'Load Saved front', exact: true }).click();
    check((await umaTrigger.innerText()).includes('Ines Fujin'), 'Preset load restores Uma');
    await build.getByRole('tab', { name: 'Build', exact: true }).click();
    check(await inesLevel.inputValue() === '6', 'Unique level stays at 6');
    await build.getByRole('tab', { name: 'Presets', exact: true }).click();
    await build.locator('.ballpark-defaults summary').click();
    await build.getByRole('spinbutton', { name: 'Default speed', exact: true }).fill('1550');
    await build.getByRole('combobox', { name: 'Default mood', exact: true }).selectOption('4');
    await build.getByRole('combobox', { name: 'Default Long aptitude', exact: true }).selectOption('8');
    await build.getByRole('button', { name: 'Load ballpark Pace build', exact: true }).click();
    check(await build.getByRole('spinbutton', { name: 'Speed', exact: true }).inputValue() === '1550', 'Edited ballpark speed applied');
    await build.getByRole('tab', { name: 'Race', exact: true }).click();
    check(await build.getByRole('combobox', { name: 'Mood', exact: true }).inputValue() === '4', 'Edited ballpark mood applied');
    await build.getByRole('tab', { name: 'Build', exact: true }).click();
    check(await build.getByRole('combobox', { name: 'Long aptitude', exact: true }).inputValue() === '8', 'Edited ballpark aptitude applied');
    await build.getByRole('tab', { name: 'Presets', exact: true }).click();
    await build.locator('.ballpark-defaults summary').click();
    await build.getByRole('button', { name: 'Reset ballpark defaults', exact: true }).click();
    await build.getByRole('button', { name: 'Load Saved front', exact: true }).click();
    await page.keyboard.press('Escape');
    await page.reload();
    await page.getByRole('complementary', { name: 'Build editor', exact: true }).getByRole('tab', { name: 'Build', exact: true }).click();
    await build.getByRole('tab', { name: 'Presets', exact: true }).click();
    check(await build.getByRole('button', { name: 'Load Saved front', exact: true }).count() === 1, 'Saved preset persists');
    await build.getByRole('button', { name: 'Edit Front kit', exact: true }).click();
    check(await build.getByRole('button', { name: 'Remove skill 201241', exact: true }).count() === 1, 'Kit edits persist');
    await build.getByRole('button', { name: 'Reset Front kit to default', exact: true }).click();
    check(await build.getByRole('button', { name: 'Remove skill 200531', exact: true }).count() === 1, 'Reset restores bundled kit');
    await page.keyboard.press('Escape');
    await page.evaluate(async () => { const c = window.__SHOT_CONTROL__; await c.emit('feed-message', c.draftMessage(true)); });
    await page.getByRole('group', { name: 'Course mode', exact: true }).getByRole('button', { name: 'Draft', exact: true }).click();
    check(await page.locator('.draft-race-table tbody tr').count() === 7, 'Partial draft pads seven slots');
    check(await page.locator('.draft-race-table').getByText('Awaiting draft race', { exact: false }).count() === 6, 'Partial draft has six placeholders');
    await shot(page, 'stamina-partial-draft-' + width + 'x' + height);
    await page.evaluate(async () => { const c = window.__SHOT_CONTROL__, message = c.draftMessage(true, 1002); message.event.state.team1.pickedMaps[0].id = 'unknown'; message.event.state.team1.pickedMaps[0].track = 'Unknown fixture course'; await c.emit('feed-message', message); });
    await page.getByText('Unknown course', { exact: true }).waitFor();
    check(await page.getByRole('button', { name: /^Run (check|\d+ races)$/ }).isDisabled(), 'Unresolved draft never guesses a course');
    check((await page.locator('.draft-race-table').innerText()).includes('Unknown fixture course'), 'Unknown course preserves raw text');
    await page.getByRole('complementary', { name: 'Build editor' }).getByRole('tab', { name: 'Build', exact: true }).click();
    await shot(page, 'stamina-unknown-draft-' + width + 'x' + height);
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
    await page.getByRole('button', { name: 'Copy diagnostics', exact: true }).click();
    await page.getByText('Diagnostics copied', { exact: true }).waitFor();
    const courseDiagnostic = await page.evaluate(() => navigator.clipboard.readText());
    check(['Room code: ABC123', 'Race number: 1', 'Unknown fixture course', 'choiceKey: id:unknown', 'Reason: No exact course in the drafter pool', 'App version: 0.1.0'].every(text => courseDiagnostic.includes(text)), 'Unknown course diagnostics include raw source and versions');
    await page.context().clearPermissions();
    await page.evaluate(() => { navigator.clipboard.writeText = async () => { throw Error('denied'); }; });
    await page.getByRole('button', { name: 'Copy diagnostics', exact: true }).click();
    await page.getByText('Unable to copy diagnostics.', { exact: true }).waitFor();
    const unknownMessage = await page.evaluate(() => { const c = window.__SHOT_CONTROL__; const m = c.draftMessage(true, 1002); m.event.state.team1.pickedMaps[0].id = 'unknown'; m.event.state.team1.pickedMaps[0].track = 'Unknown fixture course'; return m; });
    await page.getByRole('button', { name: 'Choose the course', exact: true }).click();
    const poolPicker = page.getByRole('dialog', { name: 'Choose the course', exact: true });
    check(await poolPicker.locator('.pool-course-options button').count() === 104, 'Course picker uses the 104 pool courses');
    check(await poolPicker.getByRole('searchbox').evaluate(el => el === document.activeElement), 'Course picker focuses its search');
    await poolPicker.getByRole('searchbox').fill('Hanshin 3200');
    await shot(page, `stamina-course-picker-${width}x${height}`);
    await page.keyboard.press('Escape');
    check(await page.getByRole('button', { name: 'Choose the course', exact: true }).evaluate(el => el === document.activeElement), 'Course picker Escape restores row focus');
    await page.getByRole('button', { name: 'Choose the course', exact: true }).click();
    await poolPicker.getByRole('searchbox').fill('Hanshin 3200');
    await poolPicker.getByRole('button', { name: 'Hanshin 3200 · Turf · Outer to Inner', exact: true }).click();
    check(await page.getByRole('button', { name: 'Run 1 race', exact: true }).isEnabled(), 'Explicit choice enables the partial batch');
    await page.getByRole('button', { name: 'Run 1 race', exact: true }).click();
    await page.waitForFunction(() => document.querySelectorAll('.draft-race-table .draft-race-link').length === 1);
    const mappedInput = await page.evaluate(() => window.__SHOT_CONTROL__.calls.filter(c => c.command === 'stamina_check_races').at(-1).args.input.races[0]);
    check(mappedInput.map_id === 'hanshin-3200-turf-outer-to-inner' && mappedInput.ground_condition === 1 && mappedInput.weather === 1 && mappedInput.season === 1, 'Manual course uses the draft conditions');
    await page.evaluate(async message => { message.roomCode = 'XYZ789'; message.event.matchId = 'XYZ789'; message.event.version = 1003; await window.__SHOT_CONTROL__.emit('feed-message', message); }, unknownMessage);
    await page.getByText('Unknown course', { exact: true }).waitFor();
    check(await page.getByRole('button', { name: 'Choose the course', exact: true }).isEnabled(), 'A previous room’s results do not hide the new room’s unknown course');
    await page.waitForFunction(() => { const m = JSON.parse(localStorage.getItem('shots:stamina.json:last-inputs-v1')); return Object.keys(m?.courseChoices?.ABC123 ?? {}).length === 1; });
    await page.reload();
    await page.locator('.feed-status b').filter({ hasText: 'CAS7R1' }).waitFor();
    await page.evaluate(async message => { await window.__SHOT_CONTROL__.emit('feed-message', message); }, unknownMessage);
    await page.getByRole('group', { name: 'Course mode', exact: true }).getByRole('button', { name: 'Draft', exact: true }).click();
    check(await page.getByRole('button', { name: 'Run 1 race', exact: true }).isEnabled(), 'Course choice persists for the same match');
    await page.evaluate(async message => { message.roomCode = 'XYZ789'; message.event.matchId = 'XYZ789'; message.event.version = 1003; await window.__SHOT_CONTROL__.emit('feed-message', message); }, unknownMessage);
    await page.getByText('Unknown course', { exact: true }).waitFor();
    check(await page.getByRole('button', { name: 'Run 0 races', exact: true }).isDisabled(), 'Course choice never leaks to another match');
    await page.evaluate(async () => { const c = window.__SHOT_CONTROL__; await c.emit('feed-message', c.draftMessage(false, 1003)); });
    await page.getByText('7 of 7 races known', { exact: true }).waitFor();
    check(await page.locator('.draft-race-table .draft-race-link').count() === 0, 'Feed changes do not auto-run');
    await build.getByRole('tab', { name: 'Build', exact: true }).click();
    await build.getByRole('button', { name: 'Add any skill', exact: true }).click();
    await search.fill('Replay Recovery');
    await build.getByRole('listbox', { name: 'Matching skills' }).getByRole('option').first().click();
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: /^Run (check|\d+ races)$/ }).click();
    await page.waitForFunction(() => document.querySelectorAll('.draft-race-table .draft-race-link').length === 7);
    await page.getByRole('complementary', { name: 'Build editor', exact: true }).getByRole('tab', { name: 'Build', exact: true }).click();
    await shot(page, 'stamina-draft-results-' + width + 'x' + height);
    await page.locator('.draft-race-table .draft-race-link').nth(4).click();
    await page.getByText('Run details', { exact: true }).click();
    await page.getByRole('group', { name: 'Run details view' }).getByRole('button', { name: 'Chart', exact: true }).click();
    await page.locator('.stamina-chart').waitFor();
    await shot(page, 'stamina-race-detail-' + width + 'x' + height);
    await page.getByRole('group', { name: 'Run details view' }).getByRole('button', { name: 'Summary', exact: true }).click();
    check(!(await page.locator('.heal-contributions').innerText()).includes('fires'), 'Draft full activation uses the plain amount');
    const changeDraftInput = async () => {
      await build.getByRole('tab', { name: 'Race', exact: true }).click();
      await build.getByRole('checkbox', { name: 'Rushed', exact: true }).click();
      await build.getByRole('tab', { name: 'Build', exact: true }).click();
    };
    for (const [rate, state, text] of [[0.5, 'partial', 'fires in 50% of races'], [0, 'never', 'Never fires in this race'], [1, 'full', 'Replay Recovery']]) {
      await changeDraftInput();
      await page.evaluate(rate => { window.__SHOT_CONTROL__.healRate = rate; }, rate);
      await page.getByRole('button', { name: /^Run (check|\d+ races)$/ }).click();
      await page.waitForFunction(() => document.querySelectorAll('.draft-race-table .draft-race-link').length === 7);
      await page.locator('.draft-race-table .draft-race-link').nth(4).click();
      await page.getByText('Run details', { exact: true }).click();
      await page.locator('.heal-contributions').getByText(text, { exact: false }).first().waitFor();
      if (rate === 0) check(await page.locator('.heal-inactive strong').first().innerText() === '+0', 'Draft never fires contributes zero');
      if (rate < 1) await shot(page, `stamina-race-detail-heal-${state}-${width}x${height}`);
    }
    await page.getByRole('button', { name: '← Back to draft races', exact: true }).click();
    await page.evaluate(async () => { const c = window.__SHOT_CONTROL__, message = c.draftMessage(false, 1004); message.event.state.team1.pickedMaps[0].conditions.ground = 'Heavy'; await c.emit('feed-message', message); });
    await page.getByRole('button', { name: 'Run 1 race', exact: true }).waitFor();
    check(await page.locator('.draft-race-link').count() === 6, 'Only the changed course loses its result');
    await page.getByRole('button', { name: 'Run 1 race', exact: true }).click();
    await page.getByRole('button', { name: 'Up to date', exact: true }).waitFor();
    check(await page.evaluate(() => window.__SHOT_CONTROL__.calls.filter(c => c.command === 'stamina_check_races').at(-1).args.input.races.length) === 1, 'Only the changed course runs');
    await changeDraftInput();
    await page.evaluate(() => { window.__SHOT_CONTROL__.slow = true; });
    await page.getByRole('button', { name: /^Run (check|\d+ races)$/ }).click();
    await page.waitForFunction(() => document.querySelectorAll('.draft-race-table .draft-race-link').length === 2);
    await page.evaluate(async () => { const c = window.__SHOT_CONTROL__, request_id = c.calls.filter(c => c.command === 'stamina_check_races').at(-1).args.input.request_id; await c.emit('stamina-progress', { request_id, race_index: 2, race_total: 7, stage: 'refining', percent: 38 }); await c.emit('stamina-progress', { request_id, race_index: 1, race_total: 7, stage: 'mapping', percent: 20 }); });
    await page.getByText('Race 3 of 7 · Refining thresholds', { exact: true }).waitFor();
    check(await page.getByRole('progressbar').getAttribute('value') === '38', 'Batch progress moves only forward');
    await shot(page, 'stamina-draft-progress-' + width + 'x' + height);
    await page.getByRole('button', { name: 'Cancel', exact: true }).click();
    await page.getByRole('button', { name: /^Run (check|\d+ races)$/ }).waitFor({ state: 'visible' });
    check(await page.locator('.draft-race-table .draft-race-link').count() === 2, 'Cancel keeps finished races');
    check(await page.getByRole('button', { name: 'Run 5 races', exact: true }).isEnabled(), 'Resume skips finished races');
    await page.getByRole('checkbox', { name: 'Include race 3', exact: true }).uncheck();
    check(await page.getByRole('button', { name: 'Run 4 races', exact: true }).isEnabled(), 'A skipped race leaves the batch');
    check((await page.locator('.draft-race-table tbody tr').nth(2).innerText()).includes('Skipped'), 'Skipped race is labelled');
    await shot(page, `stamina-draft-skipped-${width}x${height}`);
    await page.getByRole('checkbox', { name: 'Include race 3', exact: true }).check();
    check(await page.getByRole('button', { name: 'Run 5 races', exact: true }).isEnabled(), 'Including the race queues it again');
    await shot(page, `stamina-draft-cancelled-${width}x${height}`);
    await page.getByRole('group', { name: 'Course mode', exact: true }).getByRole('button', { name: 'Any course', exact: true }).click();
    check((await page.getByRole('button', { name: 'Race', exact: true }).innerText()).includes('Hanshin 3200'), 'Draft never overwrites any-course race');
    await page.getByRole('tab', { name: 'Race', exact: true }).click();
    check(await page.getByRole('group', { name: 'Target', exact: true }).getByRole('button', { name: '95%', exact: true }).getAttribute('aria-pressed') === 'true', 'Target remembered independently');
    }
    await page.close();
  }
  if (!arenaOnly && !statesOnly && !dataOnly && !usabilityOnly) {
  const narrowEditor = await open('lobby', 440, 860, { compactThreshold: 440 });
  await nav(narrowEditor, 'Stamina');
  await narrowEditor.locator('.stamina-uma-trigger').click();
  await narrowEditor.getByRole('searchbox', { name: 'Search Umas' }).fill('clippety');
  await narrowEditor.getByRole('button', { name: 'Matikanetannhauser [Clippety-Tippety-Clop]' }).click();
  await shot(narrowEditor, 'stamina-uma-long-name-440x860');
  await narrowEditor.close();
  const compactUma = await open('lobby', 1000, 700);
  await nav(compactUma, 'Stamina');
  await compactUma.evaluate(async () => { const c = window.__SHOT_CONTROL__; await c.emit('feed-message', c.draftMessage(true)); });
  await compactUma.getByRole('group', { name: 'Course mode' }).getByRole('button', { name: 'Draft', exact: true }).click();
  await compactUma.locator('.stamina-uma-trigger').click();
  await compactUma.getByRole('button', { name: 'Matikanetannhauser [Clippety-Tippety-Clop]' }).click();
  await compactUma.getByRole('button', { name: 'Run 1 race', exact: true }).click();
  await compactUma.waitForFunction(() => document.querySelectorAll('.draft-race-table .draft-race-link').length === 1);
  check(await compactUma.evaluate(() => window.__SHOT_CONTROL__.calls.filter(c => c.command === 'stamina_check_races').at(-1).args.input.build.skills.some(s => s.id === 100621)), 'Draft IPC includes the selected Uma’s unique');
  await nav(compactUma, 'Draft');
  await compactUma.getByRole('button', { name: 'Compact', exact: true }).click();
  const staminaStrip = compactUma.getByRole('button', { name: 'Open stamina for draft races' });
  await staminaStrip.waitFor();
  check(await staminaStrip.locator('.stamina-pips .pending').count() === 6, 'Compact strip shares the draft result');
  await shot(compactUma, 'stamina-uma-compact-draft-strip-440x860');
  await staminaStrip.click();
  check((await compactUma.locator('.stamina-uma-trigger').innerText()).includes('Matikanetannhauser'), 'Opening the compact stamina strip restores the draft Uma');
  await compactUma.close();
  for (const [width, height] of [[1000, 700], [1280, 800]]) {
  const empty = await open('empty', width, height);
  await empty.getByRole('button', { name: 'Stamina', exact: true }).click();
  await empty.getByRole('group', { name: 'Course mode' }).getByRole('button', { name: 'Draft', exact: true }).click();
  await empty.getByRole('heading', { name: 'No draft available' }).waitFor();
  await shot(empty, `stamina-no-draft-${width}x${height}`);
  await empty.close();
  const engineError = await open('lobby', width, height);
  await engineError.getByRole('button', { name: 'Stamina', exact: true }).click();
  await engineError.evaluate(() => { window.__SHOT_CONTROL__.failNext = true; });
  await engineError.getByRole('button', { name: 'Run check', exact: true }).click();
  await engineError.getByText('Engine error', { exact: true }).waitFor();
  await shot(engineError, `stamina-engine-error-${width}x${height}`);
  await engineError.getByRole('complementary', { name: 'Build editor' }).waitFor();
  await engineError.reload();
  await engineError.getByRole('complementary', { name: 'Build editor' }).waitFor();
  await engineError.getByRole('spinbutton', { name: 'Speed', exact: true }).focus();
  check(await engineError.getByRole('spinbutton', { name: 'Speed', exact: true }).evaluate(el => getComputedStyle(el).outlineStyle !== 'none'), 'Stamina input keyboard focus is visible');
  await engineError.close();
  if (width === 1000) {
    const missingEngine = await open('stamina-missing-engine', width, height);
    await missingEngine.getByRole('heading', { name: 'UmaLytics could not load its race data.' }).waitFor();
    check(await missingEngine.getByRole('button', { name: 'Run check', exact: true }).count() === 0, 'Missing engine blocks stamina checks');
    await shot(missingEngine, 'stamina-missing-engine-1000x700');
    await missingEngine.context().grantPermissions(['clipboard-read', 'clipboard-write']);
    await missingEngine.getByRole('button', { name: 'Copy details', exact: true }).click();
    await missingEngine.getByText('Details copied', { exact: true }).waitFor();
    check((await missingEngine.evaluate(() => navigator.clipboard.readText())).includes('engine-data'), 'Copy details includes the IPC error');
    for (const page of ['Players', 'History', 'Lobby']) await nav(missingEngine, page);
    check(await missingEngine.getByRole('heading', { name: 'UmaLytics could not load its race data.' }).count() === 0, 'Other pages remain available');
    await missingEngine.close();
  }
  const noData = await open('stamina-no-data', width, height);
  await noData.getByRole('button', { name: 'Stamina', exact: true }).click();
  await noData.getByRole('complementary', { name: 'Build editor' }).waitFor();
  await noData.getByRole('tab', { name: 'Build', exact: true }).click();
  check(await noData.getByText('Local skill data unavailable.', { exact: false }).count() === 1, 'Missing-data notice appears once, quietly');
  await noData.getByRole('button', { name: 'Add any skill', exact: true }).first().click();
  await noData.getByRole('combobox', { name: 'Search skills', exact: true }).fill('Straightaways ◎');
  check(await noData.getByRole('listbox', { name: 'Matching skills' }).getByRole('option').count() === 1, 'Fallback engine catalog remains usable without region metadata');
  check(await noData.locator('.skill-options img').count() === 0, 'No icons requested without local data');
  await shot(noData, `stamina-no-data-${width}x${height}`);
  await noData.close();
  }
  }
  if (!staminaOnly && !statesOnly && !usabilityOnly) {
  for (const [width, height] of [[1000, 700], [1280, 800]]) {
    const privatePlayer = await open('private', width, height);
    await privatePlayer.locator('.arena-card[data-state="private"]').waitFor();
    await privatePlayer.getByRole('button', { name: 'Open details for Replay Player 2', exact: true }).click();
    await privatePlayer.locator('.drawer-history .recent-match-code').first().waitFor();
    await privatePlayer.locator('.drawer-identity .team-icon').waitFor();
    check((await privatePlayer.locator('.drawer-stat-band b').allTextContents()).every(value => value === '—'), 'Private drawer never derives stats from visible history');
    check(await privatePlayer.locator('[aria-label="Player Uma stats"] tbody tr').count() === 0 && await privatePlayer.locator('.drawer-badges > span').count() === 0, 'Private history never creates Uma stats or badges');
    await privatePlayer.getByRole('button', { name: 'Close details', exact: true }).focus();
    await privatePlayer.keyboard.press('Shift+Tab');
    check(await privatePlayer.getByRole('button', { name: 'Next page', exact: true }).evaluate(el => el === document.activeElement), 'Drawer traps reverse keyboard focus');
    await privatePlayer.keyboard.press('Tab');
    check(await privatePlayer.getByRole('button', { name: 'Close details', exact: true }).evaluate(el => el === document.activeElement && getComputedStyle(el).outlineStyle !== 'none'), 'Drawer close focus is visible and trapped');
    await shot(privatePlayer, `drawer-private-${width}x${height}`);
    await privatePlayer.locator('.recent-match-code').first().click();
    await privatePlayer.locator('.match-code').waitFor();
    check(await privatePlayer.locator('.arena-player-drawer').count() === 0, 'A drawer match code opens History and closes the drawer');
    await privatePlayer.getByRole('button', { name: '← Matches', exact: true }).click();
    const stored = await privatePlayer.evaluate(() => JSON.parse(localStorage.getItem('shots:history.json:recent-matches-v1')));
    check(stored.length === 1 && Object.keys(stored[0]).sort().join(',') === 'code,label', 'Recently opened stores only codes and labels');
    await privatePlayer.close();
    const noData = await open('stamina-no-data', width, height);
    await noData.locator('.sidebar').getByRole('button', { name: 'Settings', exact: true }).click();
    await noData.getByText('Not found', { exact: true }).waitFor();
    check((await noData.locator('#settings-data').innerText()).includes('0 skills · 0 icons'), 'Settings reports missing local files without fabricated counts');
    await shot(noData, `settings-no-data-${width}x${height}`);
    await noData.close();
  }
  const compact = await open('lobby', 440, 860);
  check((await compact.locator('.team-heading .num').first().innerText()).replaceAll(',', '').includes('1688'), 'Compact and shared cards use the same conservative team rating');
  await shot(compact, 'compact-lobby-440x860');
  await tooltipOnTop(compact.locator('.compact-player-row').nth(2).locator('.discord-name'), '.discord-name-tooltip', 'Compact row shows Discord username');
  await compact.locator('.compact-player-row').nth(2).locator('.discord-name').click();
  await compact.locator('.arena-player-drawer').waitFor();
  await compact.keyboard.press('Escape');
  await compact.getByRole('button', { name: 'Open details for Replay Player 1', exact: true }).click();
  await compact.getByText('Replay Champion', { exact: true }).waitFor();
  check(await compact.locator('.player-drawer .iconbtn').evaluate(button => button.getBoundingClientRect().width === 40), 'Compact drawer close button uses shared styling');
  await compact.getByRole('tab', { name: /^Matches/ }).click();
  await compact.locator('.drawer-history .recent-match-code').first().waitFor();
  check(await compact.locator('.player-drawer').evaluate(element => element.getBoundingClientRect().width === innerWidth), 'Compact drawer is full width');
  await shot(compact, 'compact-drawer-440x860');
  await compact.keyboard.press('Escape');
  await nav(compact, 'Draft');
  await shot(compact, 'compact-draft-440x860');
  check((await compact.locator('.turn-banner').innerText()).includes('Uma pick 4 of 5'), 'Turn derived from state');
  check(await compact.locator('.slot.now').count() === 1, 'Current slot highlighted');
  check(await compact.locator('.compact-stamina-strip').count() === 0, 'No compact stamina strip before a run');
  await compact.evaluate(async () => {
    const c = window.__SHOT_CONTROL__, message = structuredClone(c.messages.at(-1));
    message.event.version = 1000;
    const s = message.event.state;
    s.draftActionHistory = [...s.team2.pickedUmas.map(uma => ({ action: 'uma-pick', actorTeam: 'team2', uma })), ...s.team1.pickedUmas.map(uma => ({ action: 'uma-pick', actorTeam: 'team1', uma }))];
    await c.emit('feed-message', message);
  });
  await compact.locator('.arena-pick-order').waitFor();
  await shot(compact, 'compact-pick-order-440x860');
  await compact.getByRole('button', { name: 'Expand to full mode' }).click();
  await compact.locator('.sidebar').getByRole('button', { name: 'Stamina', exact: true }).click();
  await compact.evaluate(async () => { const c = window.__SHOT_CONTROL__; await c.emit('feed-message', c.draftMessage(true)); });
  await compact.getByRole('group', { name: 'Course mode' }).getByRole('button', { name: 'Draft', exact: true }).click();
  await compact.getByRole('button', { name: 'Run 1 race', exact: true }).click();
  await compact.waitForFunction(() => document.querySelectorAll('.draft-race-table .draft-race-link').length === 1);
  await nav(compact, 'Draft');
  await compact.getByRole('button', { name: 'Compact', exact: true }).click();
  await compact.getByRole('button', { name: 'Open stamina for draft races' }).waitFor();
  check(await compact.locator('.stamina-pips > span').count() === 7 && await compact.locator('.stamina-pips .pending').count() === 6, 'Partial runs keep seven compact slots with pending races');
  await shot(compact, 'compact-stamina-partial-440x860');
  await compact.getByRole('button', { name: 'Open stamina for draft races' }).click();
  await compact.evaluate(async () => { const c = window.__SHOT_CONTROL__; await c.emit('feed-message', c.draftMessage(false, 1002)); });
  await compact.getByText('7 of 7 races known', { exact: true }).waitFor();
  await compact.getByRole('button', { name: 'Run 6 races', exact: true }).click();
  await compact.waitForFunction(() => document.querySelectorAll('.draft-race-table .draft-race-link').length === 7);
  const runCalls = await compact.evaluate(() => window.__SHOT_CONTROL__.calls.filter(c => c.command === 'stamina_check_races').length);
  await nav(compact, 'Draft');
  await compact.getByRole('button', { name: 'Compact', exact: true }).click();
  await compact.getByRole('button', { name: 'Open stamina for draft races' }).waitFor();
  check(await compact.locator('.stamina-pips > span').count() === 7, 'Compact stamina strip shares seven race results');
  await shot(compact, 'compact-stamina-strip-440x860');
  await compact.getByRole('button', { name: 'Open stamina for draft races' }).click();
  check(await compact.getByRole('group', { name: 'Course mode' }).getByRole('button', { name: 'Draft', exact: true }).getAttribute('aria-pressed') === 'true', 'Strip expands directly to draft stamina');
  check(await compact.evaluate(() => window.__SHOT_CONTROL__.calls.filter(c => c.command === 'stamina_check_races').length) === runCalls, 'Switching modes never reruns stamina');
  await nav(compact, 'Draft');
  await compact.getByRole('button', { name: 'Compact', exact: true }).click();
  await compact.evaluate(async () => { const c = window.__SHOT_CONTROL__, m = c.draftMessage(false, 1002); m.roomCode = 'XYZ789'; m.event.matchId = 'XYZ789'; await c.emit('feed-message', m); });
  check(await compact.locator('.compact-stamina-strip').count() === 0, 'Draft runs never leak to another match');
  await compact.getByRole('button', { name: 'Pin on top', exact: true }).click();
  check(await compact.getByRole('button', { name: 'Pin on top', exact: true }).getAttribute('aria-pressed') === 'true', 'Pin toggled');
  await compact.getByRole('button', { name: 'Expand to full mode' }).click();
  check(compact.viewportSize().width === 1280, 'Expand resizes window');
  await compact.getByRole('button', { name: 'Compact', exact: true }).click();
  check(compact.viewportSize().width === 440, 'Compact resizes window');
  await compact.reload();
  await compact.getByRole('button', { name: 'Pin on top', exact: true }).waitFor();
  check(await compact.getByRole('button', { name: 'Pin on top', exact: true }).getAttribute('aria-pressed') === 'true', 'Pin persisted');
  await compact.getByRole('button', { name: 'Expand to full mode' }).click();
  check(compact.viewportSize().width === 1280, 'Previous full size persisted');
  await compact.locator('.draft-scene').waitFor();
  check(await compact.locator('.draft-scene').isVisible(), 'Draft page persisted');
  await compact.close();
  const minimum = await open('lobby', 760, 800);
  await shot(minimum, 'lobby-760x800');
  await minimum.close();
  const empty = await open('empty', 1280, 800);
  await shot(empty, 'empty-lobby-1280x800');
  await empty.close();
  }
  if (!staminaOnly && !dataOnly && !usabilityOnly) {
    for (const [width, height] of [[1000, 700], [1280, 800]]) {
      const page = await open('lobby', width, height);
      for (const name of ['Stamina', 'Settings']) {
        await page.locator('.sidebar').getByRole('button', { name, exact: true }).click();
        await shot(page, `shell-${name.toLowerCase()}-${width}x${height}`);
      }
      await nav(page, 'Draft');
      check(await page.locator('.arena-pick-order').count() === 0, 'No strip without real snapshot history');
      for (const [index, phase] of ['map-pick', 'uma-pick', 'complete'].entries()) {
        await page.evaluate(async ({ index, phase }) => {
          const c = window.__SHOT_CONTROL__, message = structuredClone(c.messages.at(-1));
          message.event.version = 2000 + index;
          const state = message.event.state; state.phase = phase;
          if (phase === 'map-pick') { state.team1.pickedUmas = []; state.team2.pickedUmas = []; state.team1.pickedMaps = state.team1.pickedMaps.slice(0, 1); state.team2.pickedMaps = []; delete state.wildcardMap; }
          if (phase === 'complete') for (const side of [state.team1, state.team2]) while (side.pickedUmas.length < 5) side.pickedUmas.push({ id: String(100101 + side.pickedUmas.length * 100) });
          if (phase !== 'map-pick') {
            state.team1.bannedUmas = [{ id: '100701' }];
            const all = [...state.team2.pickedUmas.map(uma => ({ action: 'uma-pick', actorTeam: 'team2', uma })), ...[...state.team1.pickedUmas, ...state.team1.bannedUmas].map(uma => ({ action: 'uma-pick', actorTeam: 'team1', uma }))];
            state.draftActionHistory = all;
          }
          await c.emit('feed-message', message);
        }, { index, phase });
        if (phase !== 'map-pick') {
          await page.locator('.arena-pick-order').waitFor();
          check(await page.locator('.arena-pick-order li').first().getAttribute('class') === 'team-2', 'Pick strip follows explicit history instead of assumed alternating order');
          check((await page.locator('.arena-draft-team').first().innerText()).includes('Gold Ship'), 'Veto remains in the original picking team’s slot');
        }
        await shot(page, `draft-${phase}-${width}x${height}`);
        if (phase === 'complete') check(await page.locator('.arena-race:not(.pending)').count() === 7, 'Finished draft shows seven races and conditions');
      }
      await page.evaluate(async () => { const c = window.__SHOT_CONTROL__; await c.emit('feed-message', { v: 1, type: 'left' }); await c.emit('feed-status', { state: 'disconnected', accepted: 12, rejected: 0 }); });
      await page.locator('.reconnect').waitFor();
      check(await page.locator('.dimmed .arena-draft-team').count() === 2, 'Native disconnect sequence retains last draft');
      await shot(page, `draft-disconnected-${width}x${height}`);
      await nav(page, 'Lobby');
      check(await page.locator('.dimmed .arena-card').count() === 10, 'Native disconnect sequence retains last roster');
      check((await page.locator('.arena-stats').first().innerText()).includes('212-119'), 'Disconnect retains loaded stats');
      await shot(page, `lobby-disconnected-${width}x${height}`);
      await page.close();
      for (const scene of ['empty', 'loading', 'profile-error', 'private', 'port-in-use', 'draft-loading', 'feed-error']) {
        const state = await open(scene, width, height);
        if (scene === 'loading') {
          try { await state.locator('.arena-loading').first().waitFor(); }
          catch (error) { console.error(await state.locator('body').innerText()); console.error(await state.evaluate(() => window.__SHOT_CONTROL__.calls.filter(c => c.command === 'plugin:http|fetch').map(c => c.args.clientConfig.url))); throw error; }
        }
        if (scene === 'profile-error') await state.locator('.feed-banner.error').waitFor();
        if (scene === 'private') await state.locator('.arena-card[data-state="private"]').waitFor();
        await shot(state, `lobby-${scene}-${width}x${height}`);
        await nav(state, 'Draft');
        if (scene === 'draft-loading') await state.locator('.draft-loading').waitFor();
        await shot(state, `draft-${scene}-${width}x${height}`);
        if (scene === 'port-in-use') {
          await state.context().grantPermissions(['clipboard-read', 'clipboard-write']);
          await state.getByRole('button', { name: 'Copy diagnostics', exact: true }).click();
          await state.getByText('Diagnostics copied', { exact: true }).waitFor();
          const diagnostic = await state.evaluate(() => navigator.clipboard.readText());
          check(!/100000000000000|CAS7R1|token|discord/i.test(diagnostic), 'Copied diagnostics contain no room codes, IDs or tokens');
          await state.getByRole('button', { name: 'Retry', exact: true }).click();
          check(await state.evaluate(() => window.__SHOT_CONTROL__.calls.filter(c => c.command === 'start_feed').length) === 2, 'Port conflict Retry invokes the existing listener command');
        }
        await state.close();
      }
    }
    for (const [width, columns] of [[1000, 5], [900, 4], [780, 3], [640, 2], [600, 2]]) {
      const page = await open('lobby', width, 700, { compactThreshold: 600 });
      check(await page.locator('.arena-player-grid').first().evaluate(grid => getComputedStyle(grid).gridTemplateColumns.split(' ').length) === columns, `Lobby ${columns} columns at ${width}px`);
      check(await page.locator('.arena-card').evaluateAll(cards => new Set(cards.map(card => Math.round(card.getBoundingClientRect().height))).size) === 1, 'Lobby cards have equal heights');
      check((await page.locator('.arena-stats').first().innerText()).includes('212-119'), 'Triple-digit records fit the four-stat row');
      await shot(page, `lobby-${columns}columns-${width}x700`);
      await nav(page, 'Draft');
      await shot(page, `draft-resize-${width}x700`);
      if (width === 600) { await page.setViewportSize({ width: 599, height: 700 }); await page.locator('.compact-header').waitFor(); check(await page.locator('.sidebar').count() === 0, '600px preference switches compact below threshold'); }
      await page.close();
    }
    const focus = await open('lobby', 1000, 700);
    await focus.keyboard.press('Tab');
    await focus.locator('.arena-card-hit').first().focus();
    check(await focus.locator('.arena-card-hit').first().evaluate(button => getComputedStyle(button).outlineStyle !== 'none'), 'Keyboard focus is visible');
    await shot(focus, 'lobby-keyboard-focus-1000x700');
    await focus.close();
  }
  if (!staminaOnly && !arenaOnly && !statesOnly && !dataOnly && !usabilityOnly) await (await import('./shots-player-drawer.mjs')).runPlayerDrawerShots({ open, nav, shot, check });
  if (!staminaOnly && !arenaOnly && !statesOnly && !dataOnly) await (await import('./shots-usability.mjs')).runUsabilityShots({ open, nav, shot, check });
  if (!staminaOnly && !arenaOnly && !statesOnly && !dataOnly && !usabilityOnly) await (await import('./shots-updater.mjs')).runUpdateShots({ open, nav, shot, check });
  if (!staminaOnly && !arenaOnly && !statesOnly && !dataOnly && !usabilityOnly) await (await import('./shots-blessing.mjs')).runBlessingShots({ open, nav, shot, check });
  if (!staminaOnly && !arenaOnly && !statesOnly && !dataOnly && !usabilityOnly) await runDesktopPrepShots({ open, nav, shot, check });
  }
  check(failures.length === 0, failures.join('\n'));
  console.log(`${checks} checks passed; screenshots: ${out}`);
} finally { await browser?.close(); await server.close(); }
