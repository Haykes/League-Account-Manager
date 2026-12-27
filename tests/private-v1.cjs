// npm run test:ui — see tests/V1.md for browser setup.
const { before, after, test } = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const { existsSync } = require("node:fs");

let server, browser, base;
before(async () => {
  const { default: puppeteer } = await import("puppeteer-core");
  const executablePath = process.env.CHROME_PATH || [
    "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
    "C:/Program Files/Microsoft/Edge/Application/msedge.exe",
    "C:/Program Files/Google/Chrome/Application/chrome.exe",
  ].find(existsSync);
  assert.ok(executablePath && existsSync(executablePath), "Set CHROME_PATH to an installed Edge or Chrome executable");
  if (!process.env.BASE_URL) {
    const { createServer } = await import("vite");
    const root = path.resolve(__dirname, "..");
    server = await createServer({
      configFile: path.join(root, "vite.config.ts"),
      root: path.join(root, "ui"),
      server: { host: "127.0.0.1", port: 0, strictPort: false, hmr: false },
      logLevel: "error",
    });
    await server.listen();
  }
  base = new URL(process.env.BASE_URL || server.resolvedUrls.local[0]);
  assert.ok(base.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(base.hostname),
    "Preview must be served by a local Vite instance");
  browser = await puppeteer.launch({
    executablePath, headless: true,
    args: ["--lang=fr-FR", "--disable-background-networking", "--disable-extensions"],
  });
});

after(async () => {
  try { await browser?.close(); } finally { await server?.close(); }
});

const cards = "#accounts .card[data-key]";
const fox = '#accounts .card[data-key="euw:mainacc01"]';
const lux = '#accounts .card[data-key="euw:gm_lux"]';

preview("Un portrait arrivé pendant la connexion suit le bon compte et résiste à une panne", async ({ page, click, view, visible, fill, ctrl }) => {
  await fill("#search", "Hextech Fox");
  await page.waitForFunction(() => document.querySelectorAll("#accounts .card").length === 1 &&
    document.querySelector("#inspector .queue small"));
  await view("grid");
  // Exercise the real invoke boundary in this isolated browser context only.
  await page.evaluate(() => {
    const swatch = document.createElement("canvas");
    swatch.width = swatch.height = 8;
    const ctx = swatch.getContext("2d");
    const paint = color => {
      ctx.fillStyle = color;
      ctx.fillRect(0,0,8,8);
      return "data:image/png," + Array.from(atob(swatch.toDataURL().split(",")[1]), c =>
        "%" + c.charCodeAt(0).toString(16).padStart(2,"0")).join("");
    };
    const icon = paint("#b9cc82"), champion = paint("#777889");
    window.testCalls = [];
    window.__TAURI_INTERNALS__ = {invoke: async (method, args) => {
      window.testCalls.push([method, args]);
      if (window.testFailure) throw {code:"profile_unavailable"};
      await new Promise(resolve => {window.releasePortrait = resolve});
      return {icon, wins:17, losses:8, fetchedAt:Date.now(), flex:null, matches:[],
        champions:[{name:"Vi",wins:5,losses:1}], championIcons:{Vi:champion}};
    }};
  });
  await ctrl("r");
  await page.waitForFunction(() => !!window.releasePortrait);
  await click('[data-panel="login"]');
  await visible(".login-portrait");
  assert.equal(await page.$(".login-portrait img"), null);
  await page.evaluate(() => window.releasePortrait());
  await page.waitForFunction(() => [".login-portrait img","#accounts img.avatar","#inspector img.heroAvatar",".match.champ img"]
    .every(s => document.querySelector(s)?.naturalWidth === 8));
  const calls = await page.evaluate(() => window.testCalls);
  assert.deepEqual(calls[0],["profile_stats",{riotId:"Hextech Fox#EUW",region:"euw",portraits:true,refresh:true}]);
  await click('[data-login="close"]:not([hidden])');
  await page.waitForSelector(".login-overlay", {hidden:true});
  await page.evaluate(()=>{window.testFailure=true});
  await ctrl("r");
  await visible('[data-panel="retry"]');
  assert.equal(await page.$eval("#accounts img.avatar", img => img.naturalWidth),8);
  await view("wide");
  assert.equal(await page.$eval(".medal img.avatar", img => img.naturalWidth),8);
});

// Each scenario starts with its own in-memory accounts and empty browser storage.
function preview(title, scenario, { scene, firstRun = false } = {}) {
  test(title, { timeout: 60000 }, async t => {
    const context = await browser.createBrowserContext();
    t.after(() => context.close());
    const page = await context.newPage();
    const errors = [];
    page.setDefaultTimeout(7500);
    await page.setViewport({ width: 1440, height: 810 });
    await page.emulateMediaFeatures([{ name: "prefers-reduced-motion", value: "reduce" }]);
    await page.setBypassServiceWorker(true);
    await page.setRequestInterception(true);
    page.on("request", request => {
      const url = new URL(request.url());
      if (url.origin === base.origin || ["data:", "blob:"].includes(url.protocol)) return request.continue();
      errors.push("Blocked external request to " + url.origin);
      return request.abort();
    });
    page.on("pageerror", error => errors.push(error.message));
    page.on("response", response => {
      if (response.status() >= 400) errors.push(response.status() + " " + new URL(response.url()).pathname);
    });
    if (!firstRun) {
      await page.evaluateOnNewDocument(() => localStorage.setItem("leagueaccounts.dev.lang", "fr"));
    }
    const visible = (selector, timeout) => page.waitForSelector(selector, { visible: true, timeout });
    const hidden = selector => page.waitForSelector(selector, { hidden: true });
    const click = (selector, options) => page.locator(selector).click(options);
    const view = async mode => {
      if (mode !== "wide" && await page.$("#inspector .showcase")) await click("#leaveWide");
      const button = 'button[data-view="' + mode + '"]';
      if (!await page.$(button + '[aria-pressed="true"]')) await click(button);
      await visible(button + '[aria-pressed="true"]');
      await visible(mode === "wide" ? "#inspector .showcase" : "#inspector .hero");
    };
    const filter = async (selector, value) => {
      if (await page.$("#filters[hidden]")) await click("#filtersBtn");
      await visible(selector);
      await page.select(selector, value);
      if (await page.$("#filters:not([hidden])")) await click("#done");
      await hidden("#filters");
    };
    const text = async selector => {
      await visible(selector);
      return page.$eval(selector, el => el.innerText);
    };
    const fill = async (selector, value) => {
      await visible(selector);
      await page.focus(selector);
      await page.$eval(selector, input => input.select());
      if (value) await page.keyboard.sendCharacter(value);
      else await page.keyboard.press("Backspace");
    };
    const ctrl = async key => {
      await page.keyboard.down("Control");
      try { await page.keyboard.press(key); } finally { await page.keyboard.up("Control"); }
    };
    const count = async expected => {
      try {
        await page.waitForFunction((selector, n) => document.querySelectorAll(selector).length === n, {}, cards, expected);
      } catch (error) {
        assert.equal(await page.$$eval(cards, rows => rows.length), expected, "Unexpected number of visible accounts");
        throw error;
      }
    };
    const ready = async (expected = scene === "empty" ? 0 : 11) => {
      await visible("body.ready " + (expected ? cards : "#empty"), 20000);
      assert.equal(await page.evaluate(() =>
        !("__TAURI_INTERNALS__" in window) && document.querySelector("#dev-tools")?.hidden === false
      ), true, "The browser-only development mock is required");
      if (!firstRun) assert.match(await page.evaluate(() => document.documentElement.lang), /^fr\b/i);
      await count(expected);
    };
    try {
      const url = new URL(base);
      if (scene) url.searchParams.set("scene", scene);
      await page.goto(url.href, { waitUntil: "domcontentloaded", timeout: 30000 });
      await ready();
      await scenario({ page, ready, visible, hidden, text, click, fill, ctrl, count, view, filter });
    } finally {
      if (errors.length) t.diagnostic(errors.join("\n"));
    }
    assert.deepEqual(errors, [], "Unexpected page, network or asset errors");
  });
}

preview("Recherche, filtres cumulés, duo et rangs LoL / TFT", async ({ page, click, visible, text, fill, ctrl, count, view, filter }) => {
  await view("list");
  const search = "input#search";
  const reset = async selector => filter(selector, await page.$eval(selector, el => el.options[0].value));
  await filter("#region-filter", "EUW");
  await count(3);
  await ctrl("f");
  assert.ok(await page.$eval(search, input => input === document.activeElement));
  await fill(search, "heXteCh");
  await count(1);
  await visible(fox);
  await fill(search, "v1aucunresultat");
  await count(0);
  await visible("#empty");
  await fill(search, "");
  await count(3);
  await reset("#region-filter");
  await count(11);
  await filter("#rank-filter", "Diamond");
  await count(1);
  await visible(fox);
  await reset("#rank-filter");
  await count(11);
  const lol = await text(fox + " .rank-name");
  await click("button[data-mode=tft]");
  await count(11);
  assert.notEqual(await text(fox + " .rank-name"), lol);
  await click("button[data-mode=lol]");
  assert.equal(await text(fox + " .rank-name"), lol);
  await click("#filtersBtn");
  await click("#duo-button");
  await visible("#friend-tier");
  await page.select("#friend-tier", "Silver");
  await count(5);
  assert.match(await text("#accounts"), /Golden Boy/);
  assert.match(await text("#accounts"), /Snowball King/);
  await page.select("#friend-tier", "Iron");
  await count(4);
  assert.doesNotMatch(await text("#accounts"), /Golden Boy/);
  assert.match(await text("#accounts"), /Snowball King/);
  await page.select("#friend-tier", "all");
  await count(11);
});

preview("Favoris, passage entre liste et cartes, écrans étroits", async ({ page, click, visible, count, view }) => {
  await view("list");
  await click(fox + " [data-act=star]");
  await click("#scopes [data-scope=fav]");
  await count(1);
  await visible(fox);
  for (const mode of ["grid", "list"]) {
    await view(mode);
    await visible(fox);
    await count(1);
  }
  await click(fox + " [data-act=star]");
  await count(0);
  await visible("#empty");
  await click("#scopes [data-scope=all]");
  await count(11);
  await page.setViewport({ width: 980, height: 640 });
  for (const selector of ["html", "#accounts"]) {
    assert.ok(await page.$eval(selector, node => node.scrollWidth <= node.clientWidth + 1),
      "Horizontal overflow in " + selector);
  }
});

preview("Panorama, bibliothèque et icônes suivent le redimensionnement", async ({ page, click, visible, hidden, text, count, view }) => {
  await visible("html.isWide #stage .scene");
  await click(fox + " .pick");
  const resize = async (width, height) => {
    await page.setViewport({ width, height });
    // A completed CDP resize can precede the viewport change in the renderer.
    // Wait for the requested geometry and the corresponding CSS media queries.
    await page.waitForFunction((w, h) =>
      innerWidth === w && innerHeight === h &&
      matchMedia(`(width: ${w}px) and (height: ${h}px)`).matches,
      { polling: "raf" }, width, height);
    await page.evaluate(async () => {
      await document.fonts.ready;
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    });
  };
  for (const mode of ["wide", "grid", "list"]) {
    await view(mode);
    const sizes = [];
    for (const [width, height] of [[980, 640], [1440, 810], [2560, 1440], [980, 640]]) {
      await resize(width, height);
      await count(11);
      await visible(fox + ".selected .avatar");
      assert.match(await text("#inspectorTitle"), /Hextech Fox/);
      const size = await page.evaluate(() => {
        const avatar = document.querySelector("#accounts .selected .avatar").getBoundingClientRect();
        const login = document.querySelector("#inspector .launch");
        const rect = login.getBoundingClientRect();
        return {
          viewport: [innerWidth, innerHeight],
          width: avatar.width, height: avatar.height,
          overflow: document.documentElement.scrollWidth - innerWidth,
          reachable: login.contains(document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2)),
        };
      });
      const info = mode + " " + width + "×" + height;
      assert.deepEqual(size.viewport, [width, height], "Unexpected viewport in " + info);
      assert.ok(size.overflow <= 1, "Horizontal overflow in " + info);
      assert.ok(size.reachable, "Login button obscured in " + info);
      assert.ok(size.width > 0 && Math.abs(size.width - size.height) < 1, "Distorted avatar in " + info);
      sizes.push(size.width);
    }
    assert.ok(sizes[2] > sizes[0], "Avatar should scale with window size in " + mode);
    assert.equal(sizes[3], sizes[0], `Avatar size did not reset in ${mode}: ${sizes.join(" → ")}`);
  }
  await page.keyboard.press("p");
  await visible("#leaveWide");
  await resize(880, 640);
  await hidden("#leaveWide");
  await visible('button[data-view=list][aria-pressed=true]');
  await visible("#inspector .hero");
  await resize(1440, 810);
  await visible("html.isWide #stage .scene");
  await visible(fox + '.selected .pick[aria-pressed=true]');
  await page.keyboard.press("p");
  await visible('button[data-view=list][aria-pressed=true]');
  await visible(fox + ".selected");
});

preview("La croix protège la session et permet de réduire sans quitter", async ({page, click, visible, hidden}) => {
  await page.evaluate(async () => {
    const {bindWindowControls} = await import("/src/window-frame.ts");
    document.querySelector(".window-controls").hidden = false;
    window.called = [];
    let maximized = false;
    const sync = bindWindowControls({
      minimize: async () => { window.called.push("minimize"); },
      toggleMaximize: async () => { window.called.push("maximize"); maximized = !maximized; await sync(); },
      isMaximized: async () => maximized,
      close: async () => { window.called.push("quit"); }
    });
    await sync();
  });
  const calls = () => page.evaluate(() => window.called);
  const x = '[data-win="close"]';
  const ask = async () => { await click(x); await visible("#exit-confirm"); };
  await click('[data-win="minimize"]');
  await click('[data-win="maximize"]');
  await visible('[data-win="maximize"][aria-label="Restaurer"] .restore');
  await ask();
  await page.keyboard.press("Escape");
  await hidden("#exit-confirm");
  await visible("#inspector .showcase");
  assert.deepEqual(await calls(), ["minimize","maximize"]);
  await ask();
  await click('[data-exit="minimize"]');
  await hidden("#exit-confirm");
  assert.deepEqual(await calls(), ["minimize","maximize","minimize"]);
  await click('[data-panel="paint"]');
  await visible("#la-appearance");
  await click('[data-win="minimize"]');
  await visible("#la-appearance");
  await ask();
  await page.keyboard.press("Escape");
  await hidden("#exit-confirm");
  await visible("#la-appearance");
  await page.keyboard.press("Escape");
  await hidden("#la-appearance");
  await ask();
  await click('[data-exit="quit"]');
  await hidden("#exit-confirm");
  assert.deepEqual(await calls(), ["minimize","maximize","minimize","minimize","quit"]);
});

preview("Commandes Windows accessibles et séparées des outils, même pendant la connexion", async ({ page, click, visible, view }) => {
  // The browser preview hides the native controls. Reveal only the markup, without any native actions.
  await page.$eval("#laV1 .window-controls", controls => { controls.hidden = false; });
  const checkFrame = async mode => {
    const buttons = await page.evaluate(() => {
      const tools = [...document.querySelectorAll("#laV1 header button, #laV1 .heroTools button")]
        .filter(el => !el.closest(".window-controls") && el.checkVisibility({ visibilityProperty: true, opacityProperty: true }));
      const entries = [...document.querySelectorAll("#laV1 .window-controls [data-win]")].map(el => {
        const r = el.getBoundingClientRect();
        const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        const overlap = tools.find(tool => {
          const t = tool.getBoundingClientRect();
          return t.left < r.right && t.right > r.left && t.top < r.bottom && t.bottom > r.top;
        });
        return [el.dataset.win, {
          label: el.getAttribute("aria-label") || el.innerText.trim(),
          left: r.left, right: r.right, width: r.width, height: r.height,
          inside: r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight,
          clickable: !el.disabled && hit?.closest("button") === el,
          overlap: overlap?.outerHTML.slice(0, 120),
        }];
      });
      return Object.fromEntries(entries);
    });
    const { width, height } = page.viewport();
    const context = mode + " " + width + "×" + height;
    for (const [action, label] of Object.entries({ minimize: /Réduire/i, maximize: /Agrandir|Restaurer/i, close: /Fermer/i })) {
      const button = buttons[action];
      const info = action + " · " + context;
      assert.ok(button, "Commande absente · " + info);
      assert.match(button.label, label, info);
      assert.ok(button.width >= 44 && button.height >= 36, "Cible trop petite · " + info);
      assert.ok(button.inside && button.clickable, "Cible inaccessible · " + info);
      assert.equal(button.overlap, undefined, "Un autre outil chevauche la commande · " + info);
    }
    assert.ok(buttons.minimize.right <= buttons.maximize.left, "Réduire chevauche Agrandir · " + context);
    assert.ok(buttons.close.left - buttons.maximize.right >= 14, "Fermer trop proche des autres boutons · " + context);
  };
  await view("list");
  for (const [width, height] of [[880, 600], [1920, 1080], [1401, 787]]) {
    await page.setViewport({ width, height });
    for (const mode of width < 910 ? ["list", "grid"] : ["wide", "grid", "list"]) {
      await view(mode);
      await checkFrame(mode);
    }
  }
  await click(fox + " .pick");
  await click('#inspector [data-panel="login"]');
  await visible('.login-overlay [data-login="cancel"]');
  await checkFrame("connexion");
  await page.setViewport({ width: 880, height: 600 });
  await checkFrame("connexion");
});

preview("Au repos, le compte à rebours invisible ne réécrit pas la barre d’outils", async ({ page }) => {
  await page.mouse.move(2, 2);
  const count = await page.evaluate(async () => {
    const root = document.getElementById("schedule");
    if (root.matches(":focus, :hover")) throw Error("Bouton encore actif");
    let changes = 0;
    const observer = new MutationObserver(records => { changes += records.length; });
    for (const target of [root, document.getElementById("status-note")]) {
      observer.observe(target, {childList:true, characterData:true, subtree:true});
    }
    await new Promise(resolve => setTimeout(resolve, 1250));
    observer.disconnect();
    return changes;
  });
  assert.equal(count, 0);
});

preview("Couleur conservée sans libellé automatique dans Panorama, la liste et les cartes", async ({ page, view, click, text, fill, hidden }) => {
  await view("wide");
  await click(fox + " .pick");
  const checkProfile = async (mode, custom) => {
    await view(mode);
    // Read rendered text on the visible containers. A colour may remain in an accessible name or tooltip.
    for (const selector of [fox, "#inspector"]) {
      const content = await text(selector);
      assert.match(content, /Hextech Fox/i);
      assert.equal(/Turquoise/i.test(content), custom, mode + " " + selector);
      assert.equal(await page.$eval(selector, el => getComputedStyle(el).getPropertyValue("--ink").trim()), "#4adfc9");
    }
  };
  for (const mode of ["wide", "list", "grid"]) await checkProfile(mode, false);
  // The same word, explicitly chosen by the user, must still be displayed.
  await click("#inspector .heroTools [data-panel=paint]");
  await fill("#la-appearance [name=alias]", "Turquoise");
  await click("#la-appearance button[type=submit]");
  await hidden("#la-appearance");
  for (const mode of ["grid", "list", "wide"]) await checkProfile(mode, true);
});

preview("Personnalisation par compte, annulation et conservation après tri et redémarrage", async ({ page, click, visible, text, fill, filter, ready }) => {
  const edit = "#inspector .place[data-panel=paint]";
  const dialog = "#la-appearance";
  const close = () => page.waitForFunction(() => !document.getElementById("la-appearance"));
  const label = "Équipe du soir";
  const hasLabel = async () => (await text("#inspector")).includes(label);
  const colors = () => page.$$eval(cards, rows => Object.fromEntries(rows.map(row =>
    [row.dataset.key, row.style.getPropertyValue("--ink")])));
  const initial = await colors();
  assert.equal(new Set(Object.values(initial)).size, 11);
  await click(fox + " .pick");
  assert.equal(await hasLabel(), false);
  await click(edit);
  await fill(dialog + " [name=alias]", label);
  await click(dialog + ' [data-place="6"]');
  await page.keyboard.press("ArrowRight");
  await visible(dialog + ' [data-place="7"][aria-pressed=true]');
  assert.equal(await text(dialog + " .la-scene-name"), "Citadelle de braise");
  await page.keyboard.press("Escape");
  await close();
  assert.equal(await hasLabel(), false);
  assert.deepEqual(await colors(), initial);

  await click(edit);
  await fill(dialog + " [name=alias]", label);
  await click(dialog + ' [data-place="7"]');
  await click(dialog + ' [data-paint="10"]');
  await click(dialog + " button[type=submit]");
  await close();
  await visible("#stage .scene.art7");
  assert.equal(await text(fox + " .rep"), label);
  assert.equal(await hasLabel(), true);
  const saved = await colors();
  assert.deepEqual(saved, { ...initial, "euw:mainacc01": "#84e8a4" });
  await filter("#sort", "level");
  assert.deepEqual(await colors(), saved);
  await page.reload({ waitUntil: "domcontentloaded" });
  await ready();
  assert.deepEqual(await colors(), saved);
  await click(lux + " .pick");
  assert.equal(await hasLabel(), false);
  await click(fox + " .pick");
  await visible("#stage .scene.art7");
  assert.equal(await hasLabel(), true);
  assert.equal(await text(edit + " span"), "Citadelle de braise");
});

preview("Paysage personnel local, validation, rechargement et retour au catalogue", async ({ page, click, visible, text, ready }) => {
  const edit = "#inspector .place[data-panel=paint]";
  const save = async () => {
    await click("#la-appearance button[type=submit]");
    await page.waitForFunction(() => !document.getElementById("la-appearance"));
  };
  await click(fox + " .pick");
  await click(edit);
  const file = await page.waitForSelector("#la-appearance input[type=file]");
  await file.uploadFile(path.resolve(__dirname, "../ui/index.html"));
  assert.match(await text("#la-appearance [role=alert]"), /PNG.*JPEG.*WebP/);
  await file.uploadFile(path.resolve(__dirname, "../ui/public/scenes/paysages.png"));
  await visible("#la-appearance .la-preview .la-personal");
  await save();
  await visible("#stage .ownScene");
  await page.reload({ waitUntil: "domcontentloaded" });
  await ready();
  await click(fox + " .pick");
  await visible("#stage .ownScene");
  assert.match(await page.$eval("#stage .ownScene", el => el.style.getPropertyValue("--art")), /blob:/);
  await click(edit);
  await click('#la-appearance [data-place="1"]');
  await save();
  await visible("#stage .art1:not(.ownScene)");
  assert.equal(await text(edit + " span"), "Port du couchant");
});

preview("Tri, navigation, synchronisation du volet et menu contextuel", async ({ page, click, visible, hidden, text, view, filter }) => {
  await view("list");
  const sync = async (card, name) => {
    await visible(card + ".selected");
    assert.equal(await page.$$eval("#accounts .card.selected", els => els.length), 1);
    assert.match(await text("#inspector"), name);
  };
  await filter("select#sort", "level");
  assert.match(await text(cards), /Lux Main/);
  await click(lux + " .pick");
  await page.keyboard.press("ArrowDown");
  await sync(fox, /Hextech Fox/);
  await click("#inspector [data-panel=prev]");
  await sync(lux, /Lux Main/);
  await click("#inspector [data-panel=next]");
  await sync(fox, /Hextech Fox/);
  await click(lux + " .pick", { button: "right" });
  await visible("#menu-root .menu");
  await sync(lux, /Lux Main/);
  await page.keyboard.press("Escape");
  await hidden("#menu-root .menu");
  await sync(lux, /Lux Main/);
  await click("#inspector [data-panel=close]");
  await visible("#inspector .showcase");
  await sync(lux, /Lux Main/);
  await click("#inspector [data-panel=details]");
  assert.match(await text(".modal .detailSheet"), /Lux Main/);
  await click(".modal [data-value=close]");
  await hidden(".modal");
  await click("#leaveWide");
  await visible("#inspector .hero");
  await sync(lux, /Lux Main/);
});

preview("Menu au clavier, navigation, focus contenu et retour au bouton d’origine", async ({ page, view, click, visible, hidden }) => {
  await view("list");
  const trigger = lux + ' [data-act="menu"]';
  const items = '#menu-root [role="menuitem"]';
  const focused = () => page.$$eval(items, buttons => buttons.indexOf(document.activeElement));
  await click(trigger);
  await visible(items);
  const length = await page.$$eval(items, buttons => buttons.length);
  assert.ok(length > 2);
  await page.waitForFunction(selector => document.activeElement === document.querySelector(selector), {}, items);
  await page.keyboard.press("ArrowDown");
  assert.equal(await focused(), 1);
  await page.keyboard.press("End");
  assert.equal(await focused(), length - 1);
  await page.keyboard.press("Home");
  assert.equal(await focused(), 0);
  await page.keyboard.press("Tab");
  assert.ok(await focused() >= 0, "Tab ne doit pas atteindre les comptes sous le menu");
  await page.keyboard.press("Escape");
  await hidden("#menu-root .menu");
  assert.equal(await page.$eval(trigger, button => document.activeElement === button), true);
});

preview("Panorama en grands caractères, filtres Duo compacts et noms lisibles en ultralarge", async ({ page, view, click, visible, text, hidden }) => {
  await view("wide");
  await page.evaluate(() => document.documentElement.classList.add("big"));
  await page.setViewport({ width: 910, height: 570 });
  await visible("#inspector .showcase");
  await click("#filtersBtn");
  await click("#duo-button");
  await visible("#friend-wrap");
  assert.equal((await text("#duo-clear")).trim(), "Effacer le duo");
  // Measure before clicking in the panel. Automatic scrolling could otherwise hide clipping.
  const geometry = await page.$eval("#filters", panel => {
    const rect = panel.getBoundingClientRect();
    const hit = selector => {
      const el = panel.querySelector(selector);
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0 && [r.top + 2, r.bottom - 2].every(y =>
        el.contains(document.elementFromPoint(r.left + r.width / 2, y)));
    };
    return {
      clearOfTitle: rect.top >= document.querySelector("#titlebar").getBoundingClientRect().bottom - 1,
      insideWindow: rect.bottom <= innerHeight + 1,
      server: hit("#region-filter"), close: hit("#done"),
    };
  });
  assert.deepEqual(geometry, { clearOfTitle: true, insideWindow: true, server: true, close: true });
  await page.keyboard.press("Escape");
  await hidden("#filters");
  for (const [width, height] of [[1920, 600], [2560, 840], [3840, 2160]]) {
    await page.setViewport({ width, height });
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    const clipped = await page.$$eval("#accounts .pick strong", names => {
      const rail = document.querySelector("#accounts").getBoundingClientRect();
      return !names.length || names.some(name => {
        const rect = name.getBoundingClientRect();
        return rect.height <= 0 || name.scrollHeight > name.clientHeight + 1 ||
          rect.top < rail.top - 1 || rect.bottom > rail.bottom + 1;
      });
    });
    assert.equal(clipped, false, "Nom de compte rogné en " + width + " × " + height);
  }
});

preview("Ordre et sélection conservés après actualisation groupée et changement de vue", async ({ page, view, filter, click, ctrl, visible, text }) => {
  await view("list");
  await filter("#sort", "name");
  await click(lux + " .pick");
  const keys = () => page.$$eval(cards, rows => rows.map(row => row.dataset.key));
  const before = await keys();
  // The mock returns the same ranks. Synchronize on the full refresh, not its individual events.
  await ctrl("r");
  await page.waitForSelector('#schedule[aria-busy="true"]');
  await view("grid");
  await page.waitForSelector('#schedule[aria-busy="false"]');
  await view("list");
  assert.deepEqual(await keys(), before);
  assert.equal(await page.$eval("#sort", select => select.value), "name");
  assert.equal(await page.$$eval(cards + ".selected", rows => rows.length), 1);
  await visible(lux + ".selected");
  assert.match(await text("#inspectorTitle"), /Lux Main/);
  assert.equal(await page.$('#accounts .pick[aria-busy="true"]'), null);
});

preview("Ordre manuel par glissement du portrait et Alt + flèches, persistance et retour au tri par rang", async ({ page, view, ready, filter, visible }) => {
  await view("list");
  const keys = () => page.$$eval(cards, rows => rows.map(row => row.dataset.key));
  const sort = () => page.$eval("#sort", select => select.value);
  const ranked = await keys();
  const manual = [ranked[1], ranked[0], ...ranked.slice(2)];
  const first = cards + ":first-child";
  const second = cards + ":nth-child(2)";
  const move = async (selector, key) => {
    await page.focus(selector);
    await page.keyboard.down("Alt");
    try { await page.keyboard.press(key); } finally { await page.keyboard.up("Alt"); }
  };
  assert.equal(await sort(), "rank");
  const source = await (await visible(second + " .profile-face")).boundingBox();
  const target = await (await visible(first + " .profile-face")).boundingBox();
  await page.mouse.move(source.x + source.width / 2, source.y + source.height / 2);
  await page.mouse.down();
  try {
    await page.mouse.move(target.x + target.width / 2, target.y + target.height / 4, { steps: 12 });
  } finally { await page.mouse.up(); }
  assert.deepEqual(await keys(), manual);
  assert.equal(await sort(), "manual");
  const stored = await page.evaluate(() => JSON.parse(localStorage.getItem("leagueaccounts.dev.prefs")).order);
  assert.deepEqual(stored, manual.map(id => "demo-" + id));
  await page.reload({ waitUntil: "domcontentloaded" });
  await ready();
  await view("list");
  assert.equal(await sort(), "manual");
  assert.deepEqual(await keys(), manual);
  await move(first, "ArrowDown");
  assert.deepEqual(await keys(), ranked);
  await move(second, "ArrowUp");
  assert.deepEqual(await keys(), manual);
  await filter("#sort", "rank");
  assert.equal(await sort(), "rank");
  assert.deepEqual(await keys(), ranked);
});

preview("Libellé Duo et rôle Mid propres à un compte, conservés et recherchables", async ({ page, click, view, visible, hidden, fill, count, ready }) => {
  await view("wide");
  await click(fox + " .pick");
  const edit = "#inspector .place[data-panel=paint]";
  await click(edit);
  await click("#la-appearance [data-preset=Duo]");
  await click("#la-appearance [data-role=mid]");
  await visible("#la-appearance [data-role=mid][aria-pressed=true]");
  await click("#la-appearance button[type=submit]");
  await hidden("#la-appearance");
  const checkMarker = async () => {
    await visible(fox + " .la-role-icon");
    assert.equal(await page.$eval(fox + " .rep span", node => node.textContent.trim()), "Duo");
    assert.equal(await page.$(lux + " .la-role-icon"), null);
  };
  await view("list");
  await checkMarker();
  await page.reload({ waitUntil: "domcontentloaded" });
  await ready();
  await view("list");
  await checkMarker();
  await fill("#search", "mid duo");
  await count(1);
  await visible(fox);
});

preview("La session confirmée reste sur le bon compte et disparaît si la confirmation est perdue", async ({ page, click, view, visible, hidden }) => {
  await view("list");
  await visible(fox + ".session-active");
  await click(fox + " .pick");
  await visible("#inspector .session-caption");
  await click(lux + " .pick");
  await visible(lux + ".selected");
  await hidden("#inspector .session-caption");
  await visible(fox + ".session-active");
  assert.equal(await page.$$eval(cards + ".session-active", rows => rows.length), 1);
  await click(fox + " .pick");
  await visible("#inspector .session-caption");
  await page.evaluate(async () => {
    const { api } = await import("/src/api.ts");
    api.activeSession = async () => {
      window.sessionCheckedAgain = true;
      return { preferenceId: null, inGame: false };
    };
    window.dispatchEvent(new Event("focus"));
  });
  await page.waitForFunction(() => window.sessionCheckedAgain);
  await hidden(cards + ".session-active");
  await hidden("#inspector .session-caption");
  await visible(fox + ".selected");
});

preview("Aperçu de la connexion depuis le menu, fermeture par Échap sans connexion ni changement des récents", async ({ page, view, click, visible, hidden, text, count }) => {
  await view("list");
  const recent = () => page.evaluate(() => JSON.parse(localStorage.getItem("leagueaccounts.dev.prefs") || "{}").recent ?? []);
  const before = await recent();
  await page.evaluate(async () => {
    const { api } = await import("/src/api.ts");
    window.loginCalls = [];
    for (const method of ["login", "cancelLogin"]) {
      api[method] = async () => { window.loginCalls.push(method); };
    }
  });
  await click(lux + " .pick", { button: "right" });
  const item = "#menu-root [role=menuitem]";
  await visible(item);
  const index = await page.$$eval(item, items => items.findIndex(button =>
    button.textContent.trim() === "Aperçu de la connexion"));
  assert.notEqual(index, -1, "Aperçu absent du menu contextuel");
  await click(item + '[data-index="' + index + '"]');
  await visible(".login-overlay.is-preview");
  assert.match(await text(".login-overlay .login-account"), /Lux Main/);
  await page.keyboard.press("Escape");
  await hidden(".login-overlay");
  assert.deepEqual(await page.evaluate(() => window.loginCalls), []);
  assert.deepEqual(await recent(), before);
  await click("#scopes [data-scope=recent]");
  await count(0);
});

// Hold the real overlay at signIn with a mock account. No wall-clock race
// against the mock backend advancing from one login step to the next.
async function holdSignIn(page) {
  await page.evaluate(async () => {
    const { api } = await import("/src/api.ts");
    const { openLoginOverlay } = await import("/src/login.ts");
    const { appearance, initials } = await import("/src/edition.ts");
    const [account] = await api.listAccounts();
    window.testLogin = openLoginOverlay({
      account, appearance: { ...appearance(account), avatar: "", initials: initials(account), plain: false },
      viaRiot: true, launchGame: true, closeLeague: false, onCancel() {},
    });
    window.testLogin.step("signIn");
  });
  await page.waitForSelector('.login-steps [data-step="signIn"][aria-current="step"]', { visible: true });
}

async function checkLoginButton(page, action) {
  for (const [width, height] of [[1297, 668], [880, 600]]) {
    await page.setViewport({ width, height });
    // Test before clicking. Puppeteer's automatic scrolling could hide clipping.
    const reachable = await page.$eval('.login-overlay [data-login="' + action + '"]', button => {
      const { top, bottom, left, right, width, height } = button.getBoundingClientRect();
      const x = (left + right) / 2;
      return !button.disabled && width > 0 && height > 0 && left >= 0 && right <= innerWidth &&
        top >= 0 && bottom <= innerHeight && [top + 3, bottom - 3].every(y =>
          button.contains(document.elementFromPoint(x, y)));
    });
    assert.ok(reachable, action + " inaccessible en " + width + " × " + height);
  }
}

const noLoginLoop = () => !document.querySelector(".login-overlay").getAnimations({ subtree: true })
  .some(a => a.playState === "running" && a.effect.getTiming().iterations === Infinity);

async function checkLoginRotation(page) {
  const start = await page.$eval(".login-comet", el => getComputedStyle(el).transform);
  await page.waitForFunction(initial => {
    const comet = document.querySelector(".login-comet");
    const style = getComputedStyle(comet);
    const rotation = new DOMMatrixReadOnly(style.transform === "none" ? undefined : style.transform);
    const reference = new DOMMatrixReadOnly(initial === "none" ? undefined : initial);
    return document.querySelector('.login-steps [data-step="signIn"][aria-current="step"]') &&
      comet.checkVisibility({ opacityProperty: true, visibilityProperty: true }) &&
      Math.hypot(rotation.a - reference.a, rotation.b - reference.b) > 0.25;
  }, {}, start);
}

preview("Connexion en attente, rotation visible, arrêt au succès et boutons accessibles", async ({ page, visible }) => {
  await page.emulateMediaFeatures([{ name: "prefers-reduced-motion", value: "no-preference" }]);
  await holdSignIn(page);
  await visible(".login-comet");
  await checkLoginButton(page, "cancel");
  await checkLoginRotation(page);
  const phase = await page.evaluate(() => {
    const wave = document.querySelector(".login-wave");
    const wire = document.querySelector(".active .login-wire");
    const left = getComputedStyle(wire, "::before").left;
    window.testLogin.step("signIn");
    const repeated = document.querySelector(".login-wave") === wave;
    window.testLogin.step("launchGame");
    const changed = document.querySelector(".login-wave") !== wave;
    return { left, repeated, changed };
  });
  assert.deepEqual(phase, { left: "0px", repeated: true, changed: true });
  await page.evaluate(() => window.testLogin.succeed("Connecté !"));
  await visible(".login-overlay.is-success");
  await page.waitForFunction(noLoginLoop);
  await checkLoginButton(page, "close");
});

preview("Connexion sans mouvement continu avec la préférence Windows ou celle de l’application", async ({ page }) => {
  // The preview starts with the OS preference set to reduce.
  await holdSignIn(page);
  assert.ok(await page.evaluate(noLoginLoop), "La préférence système est ignorée");
  await page.evaluate(() => document.documentElement.classList.add("still"));
  await page.emulateMediaFeatures([{ name: "prefers-reduced-motion", value: "no-preference" }]);
  await page.waitForFunction(() => matchMedia("(prefers-reduced-motion: no-preference)").matches);
  assert.ok(await page.evaluate(noLoginLoop), "La préférence de l’application est ignorée");
});

preview("Animation de connexion activée malgré la préférence Windows, sauvegardée et arrêtée par le mode réduit", async ({ page, click, visible, hidden, ready }) => {
  const option = ".modal input[name=animateLogin]";
  await click("button[data-action=settings]");
  await visible(".modal .display-options");
  assert.equal(await page.$eval(option, input => input.checked), false);
  await page.focus(".modal input[name=still]");
  await page.keyboard.press("Space");
  assert.equal(await page.$eval(option, input => input.disabled), true);
  await page.keyboard.press("Space");
  assert.equal(await page.$eval(option, input => input.disabled), false);
  await page.focus(option);
  await page.keyboard.press("Space");
  assert.equal(await page.$eval(option, input => input.checked), true);
  await click(".modal [data-value=save]");
  await hidden(".modal");
  await page.reload({ waitUntil: "domcontentloaded" });
  await ready();
  assert.ok(await page.evaluate(() => matchMedia("(prefers-reduced-motion: reduce)").matches));
  await holdSignIn(page);
  await visible(".login-comet");
  await checkLoginRotation(page);
  await page.evaluate(() => document.documentElement.classList.add("still"));
  await page.waitForFunction(noLoginLoop);
});

preview("Annulation d’une alerte, connexion simulée et profils récents", async ({ page, click, visible, hidden, text, view }) => {
  await view("list");
  await click('#accounts [data-key="tr:smurfy_tr"] [data-act=login]');
  await visible(".modal [data-value=login]");
  await click(".modal [data-value=cancel]");
  await hidden(".modal");
  assert.equal(await page.$(".login-overlay"), null);
  await click(lux + " .pick");
  await click("#inspector [data-panel=login]");
  assert.match(await text(".login-overlay .login-account"), /Lux Main/);
  await visible(".login-overlay.is-success", 16000);
  assert.equal(await page.$eval(".login-overlay [role=progressbar]", progress => progress.getAttribute("aria-label")),
    await text(".login-overlay .login-title"));
  assert.ok(await page.$eval(".login-overlay [role=progressbar]", progress =>
    Number(progress.ariaValueNow) > 0 && progress.ariaValueNow === progress.ariaValueMax));
  await click(".login-overlay [data-login=close]");
  await hidden(".login-overlay");
  await click("#scopes [data-scope=recent]");
  await visible(lux);
  assert.doesNotMatch(await text("#accounts"), /Kebab Enjoyer/);
});

preview("Ajout fictif, recherche, modification, suppression annulée puis confirmée", async ({ page, click, visible, hidden, fill, text, count, view }) => {
  await view("list");
  const dummy = "SYNTHETIC-V1-ONLY";
  const form = '.drawer [data-panel="single"] ';
  const row = '#accounts .card[data-key="euw:previewv1"]';
  await click("#open-add");
  await fill(form + "[name=accountId]", "previewv1");
  await fill(form + "[name=name]", "Test Violette#DEV");
  await page.select(form + "[name=region]", "EUW");
  await fill(form + "[name=password]", dummy);
  await fill(form + "[name=description]", "Profil fictif");
  await click(form + "button[type=submit]");
  await count(12);
  if (await page.$(".drawer")) await click(".drawer [data-close]");
  await hidden(".drawer");
  // Wait for the mock's asynchronous rank refresh before interacting with the card.
  await page.waitForFunction(selector =>
    /Argent|Silver/i.test(document.querySelector(selector)?.textContent ?? ""), {}, row + " .rank-name");
  await fill("input#search", "violette");
  await count(1);
  assert.match(await text(row), /Test Violette/);
  await fill("input#search", "");
  await count(12);
  await click(row + " .pick", { count: 2 });
  await visible(".modal [name=description]");
  assert.equal(await page.$eval(".modal [name=description]", input => input.value), "Profil fictif");
  assert.equal(await page.$eval(".modal [name=password]", input => input.value), "");
  await fill(".modal [name=name]", "Test Lilas#DEV");
  await fill(".modal [name=description]", "Profil modifié");
  await click(".modal [data-value=save]");
  await hidden(".modal");
  assert.match(await text(row), /Test Lilas/);
  assert.doesNotMatch(await text("#accounts"), /Test Violette/);
  for (const action of ["cancel", "delete"]) {
    await click(row + " .pick");
    await page.keyboard.press("Delete");
    assert.match(await text(".modal .confirm-account"), /Test Lilas/);
    await click('.modal [data-value="' + action + '"]');
    await hidden(".modal");
    await count(action === "cancel" ? 12 : 11);
  }
  assert.equal(await page.$(row), null);
  assert.equal(await page.evaluate(value => JSON.stringify(localStorage).includes(value), dummy), false);
});

preview("Réglages, avertissements JSON et conservation des préférences", async ({ page, ctrl, click, visible, hidden, text, ready }) => {
  const options = ["big", "contrast", "still", "plain"];
  const toggle = async name => {
    const selector = '.display-options [name="' + name + '"]';
    assert.equal(await page.$eval(selector, input => input.checked), false);
    await page.focus(selector);
    await page.keyboard.press("Space");
    assert.equal(await page.$eval(selector, input => input.checked), true);
  };
  await click("button[data-action=settings]");
  await visible(".modal .display-options");
  assert.equal(await page.$(".modal [name=autoUpdate], .modal [data-check-update]"), null);
  assert.match(await text(".modal .import-note"), /doublons.*Modifier.*mot de passe/s);
  await click(".modal [data-tool=export]");
  assert.match(await text(".modal .warning"), /mots de passe sont exclus/i);
  await click(".modal:has(.warning) [data-value=cancel]");
  await hidden(".modal .warning");
  await toggle("plain");
  await click(".modal [data-value=cancel]");
  await hidden(".modal");
  assert.equal(await page.$("html.plain"), null);
  await ctrl(",");
  await visible(".modal .display-options");
  for (const name of options) await toggle(name);
  await click(".modal [data-value=save]");
  await hidden(".modal");
  await visible("html.big.contrast.still.plain");
  assert.deepEqual(await page.evaluate(() => JSON.parse(localStorage.getItem("haykes.v1.dev.display"))), options);
  await page.reload({ waitUntil: "domcontentloaded" });
  await ready();
  await visible("html.big.contrast.still.plain");
  await click("button[data-action=settings]");
  await visible(".modal .display-options");
  assert.equal(await page.$$eval(".display-options input:checked", inputs => inputs.length), 4);
  await click(".modal [data-value=cancel]");
});

preview("Premier démarrage, choix de langue et ajout du mot de passe après import", async ({ page, click, visible, hidden, text, fill, count, view }) => {
  const language = ".modal select[name=language]";
  await page.waitForSelector(language);
  assert.equal(await page.evaluate(() => localStorage.getItem("leagueaccounts.dev.lang")), null);
  await page.select(language, "fr");
  await click(".modal [data-value=ok]");
  await hidden(".modal");
  assert.match(await page.evaluate(() => document.documentElement.lang), /^fr\b/i);
  assert.equal(await page.evaluate(() => localStorage.getItem("leagueaccounts.dev.lang")), "fr");
  await click("#empty [data-empty=import]");
  await count(1);
  await hidden("#empty");
  await view("list");
  assert.match(await text("#inspectorTitle"), /Iris\s*#V1/i);
  const connect = cards + " [data-act=login]";
  const action = () => page.$eval(connect, button => button.getAttribute("aria-label"));
  assert.match(await action(), /modifier|mot de passe/i);
  await click(connect);
  await visible(".modal [name=password]");
  assert.equal(await page.$(".login-overlay"), null);
  assert.equal(await page.$eval(".modal [name=name]", input => input.value), "Iris#V1");
  assert.equal(await page.$eval(".modal [name=password]", input => input.value), "");
  const dummy = "SYNTHETIC-IRIS-ONLY";
  await fill(".modal [name=password]", dummy);
  await click(".modal [data-value=save]");
  await hidden(".modal");
  await count(1);
  assert.match(await action(), /connexion|se connecter/i);
  assert.equal(await page.$(".login-overlay"), null);
  assert.equal(await page.evaluate(value => JSON.stringify(localStorage).includes(value), dummy), false);
}, { scene: "empty", firstRun: true });

preview("Conservation des favoris et du serveur après rechargement", async ({ page, click, visible, count, ready, view, filter }) => {
  await view("list");
  const queen = '#accounts .card[data-key="na:duoqueen"]';
  for (const card of [fox, queen]) await click(card + " [data-act=star]");
  await filter("#region-filter", "EUW");
  await count(3);
  await page.reload({ waitUntil: "domcontentloaded" });
  await ready(3);
  await view("list");
  assert.equal(await page.$eval("#region-filter", select => select.value), "EUW");
  await visible(fox + ' [data-act=star][aria-pressed="true"]');
  await click("#scopes [data-scope=fav]");
  await count(1);
  await visible(fox);
  await filter("#region-filter", "all");
  await count(2);
  await visible(fox);
  await visible(queen + ' [data-act=star][aria-pressed="true"]');
});

preview("Réponse tardive de Lux, profil de Fox et isolation des statistiques TFT", async ({ page, click, visible, text, view }) => {
  await view("list");
  const rate = "#inspector .record strong";
  const title = "#inspectorTitle";
  await click(fox + " .pick");
  await visible(rate);
  // Visible rows can prefetch Lux. Start with a cold entry, then wait for the real mock completion event.
  await page.evaluate(async () => {
    const { forget } = await import(new URL("/src/portraits.ts", location.href).href);
    forget({ region: "euw", name: "Lux Main#EUW" });
    window.addEventListener("la-profile", e => {
      if (e.detail.name === "Lux Main#EUW") window.luxFinished = true;
    });
  });
  await click(lux + " .pick");
  assert.match(await text(title), /Lux Main/i);
  await visible("#inspector [role=status]");
  // Allow the selection debounce and request queue to start the 400 ms mock.
  await page.evaluate(() => new Promise(resolve => setTimeout(resolve, 240)));
  assert.equal(await page.$(rate), null);
  await click(fox + " .pick");
  assert.match(await text(title), /Hextech Fox/i);
  assert.match(await text(rate), /55\s*%/);
  // A late response must never replace the active account's statistics.
  await page.waitForFunction(() => window.luxFinished);
  assert.match(await text(title), /Hextech Fox/i);
  assert.match(await text(rate), /55\s*%/);
  await click("button[data-mode=tft]");
  await visible("#inspector .vTier[data-game=tft]");
  assert.match(await text(title), /Hextech Fox/i);
  assert.equal(await page.$("#inspector .record, #inspector .history"), null);
  await click(lux + " .pick");
  assert.match(await text(title), /Lux Main/i);
  await visible("#inspector .vTier[data-game=tft]");
  assert.equal(await page.$("#inspector .record, #inspector .history"), null);
  await click("button[data-mode=lol]");
  assert.match(await text(title), /Lux Main/i);
  assert.match(await text(rate), /60\s*%/);
  await click(fox + " .pick");
  assert.match(await text(title), /Hextech Fox/i);
  assert.match(await text(rate), /55\s*%/);
});
