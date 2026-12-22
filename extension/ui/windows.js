// Where the interface lives: the docked window (this page), or a floating window that stays on top.
//
// Floating uses Document Picture-in-Picture. Chrome lists that window to extensions, so it can be moved to
// follow Chrome. That isn't promised anywhere: if it ever stops, floating still works and he moves it by hand.
import { $, el, view } from "./dom.js";
import { setTip, watchTips } from "./tips.js";

const HEADER = 44;      // Chrome's row with the window buttons, left uncovered
const TITLE_BAR = 34;   // the floating window's own bar

export function windows(app) {
  let floatId = null;      // the floating window, once Chrome has listed it
  let movedAt = 0;         // when we last moved it ourselves
  let away = null, evicted = false, awayFromChrome = false;
  const placed = async () => (await chrome.storage.local.get("placement")).placement ?? {};
  const savePlace = async (floating) => chrome.storage.local.set({ placement: { ...(await placed()), floating } });
  const ownWindow = async () => (await chrome.windows.getCurrent()).id;

  const api = {
    get floating() { return view.doc !== document; },
    /** True after a pop-out video or call took the floating slot. */
    get evicted() { return evicted; },
    /** True after it docked because he switched to another app. */
    get leftChrome() { return awayFromChrome; },

    /** Must run from a click: Chrome only opens this window for one. */
    async float() {
      if (api.floating) return;
      const saved = (await placed()).floating, main = await chrome.windows.get(app.windowId);
      const before = new Set((await chrome.windows.getAll()).map((w) => w.id));
      let popup;
      try {
        popup = await documentPictureInPicture.requestWindow({ width: Math.round(saved?.width ?? 240), height: Math.round(saved?.height ?? Math.max(300, main.height - HEADER - TITLE_BAR)), disallowReturnToOpener: true });
      } catch {
        app.toast("Chrome didn't allow floating just now. Click Float again.");
        return;
      }
      const styles = el("link", "", null, { rel: "stylesheet", href: chrome.runtime.getURL("helper.css") });
      popup.document.documentElement.lang = "en";
      popup.document.title = "Spaces";
      popup.document.head.append(styles);
      await new Promise((ready) => { styles.addEventListener("load", ready); styles.addEventListener("error", ready); });

      const parts = [...document.body.children].filter((e) => e.tagName !== "SCRIPT");
      popup.document.body.append(...parts);
      app.carousel.reset();
      view.doc = popup.document;
      view.doc.body.className = "floating";
      watchTips(view.doc);
      app.watchWindow(popup);
      evicted = awayFromChrome = false;
      away = el("div", "away", "Your spaces are in the floating window.");
      const back = el("button", "wide", "Bring them back", { type: "button" });
      back.addEventListener("click", () => popup.close());
      away.append(back);
      document.body.append(away);

      popup.addEventListener("pagehide", async () => {
        // Closed by him, by "Docked", or because another pop-out took the slot. Chrome doesn't say which.
        floatId = null;
        away.remove();
        document.body.prepend(...parts);
        app.carousel.reset();
        view.doc = document;
        evicted = app.options.place === "float" && !awayFromChrome;
        app.moved();
        await chrome.runtime.sendMessage({ type: "tuck", on: false }).catch(() => {});
        app.moved();
      });
      app.moved();
      await chrome.runtime.sendMessage({ type: "tuck", on: true }).catch(() => {});
      floatId = (await chrome.windows.getAll()).find((w) => !before.has(w.id) && w.type === "normal")?.id ?? null;
      if (!floatId) return;
      if (saved) await api.follow(await chrome.windows.get(app.windowId));
      else await api.lineUp();
    },

    dock() {
      if (api.floating) view.doc.defaultView.close();
    },

    setPlace(place) {
      app.setOptions({ place });
      evicted = awayFromChrome = false;
      if (place === "float") api.float();
      else api.dock();
    },

    /** Puts the helper tight against the chosen side of Chrome: over its tab list when floating, beside it when docked. */
    async lineUp() {
      if (!api.floating) return chrome.runtime.sendMessage({ type: "lineUp", side: app.options.side }).catch(() => {});
      if (!floatId) return;
      const [main, self] = await Promise.all([chrome.windows.get(app.windowId), chrome.windows.get(floatId)]).catch(() => []);
      if (!self) return;
      const size = view.doc.defaultView;
      await savePlace({ dx: app.options.side === "right" ? main.width - self.width : 0, dy: HEADER, width: size.innerWidth, height: size.innerHeight });
      await api.follow(main);
    },

    /** Remembers where he put the floating window, relative to Chrome. */
    async learn() {
      if (!api.floating || !floatId) return;
      const [main, self] = await Promise.all([chrome.windows.get(app.windowId), chrome.windows.get(floatId)]).catch(() => []);
      if (!self || main.state === "minimized") return;
      const size = view.doc.defaultView;
      await savePlace({ dx: self.left - main.left, dy: self.top - main.top, width: size.innerWidth, height: size.innerHeight });
    },

    async follow(main) {
      const at = (await placed()).floating;
      if (!floatId || !at || main.state === "minimized" || main.state === "fullscreen") return;
      movedAt = Date.now();
      await chrome.windows.update(floatId, { left: Math.round(main.left + at.dx), top: Math.round(main.top + at.dy) }).catch(() => {});
    },

    closeHelper: () => chrome.runtime.sendMessage({ type: "close" }).catch(() => {}),
  };

  // The floating window is only for while its Chrome window is there: it docks when Chrome is minimised or closed.
  const checkChrome = async () => {
    if (!api.floating) return;
    const main = await chrome.windows.get(app.windowId).catch(() => null);
    if (!main || main.state === "minimized") api.dock();
  };
  chrome.windows.onFocusChanged.addListener(checkChrome);

  // Chrome won't hide or minimise a floating window, so when he switches to another app it docks instead.
  // Floating again takes one click, because Chrome only opens a floating window for a click.
  let leaving = 0;
  chrome.windows.onFocusChanged.addListener((id) => {
    clearTimeout(leaving);
    if (id !== chrome.windows.WINDOW_ID_NONE || !api.floating || !app.options.onlyWithChrome) return;
    leaving = setTimeout(async () => {
      if (app.choosingFile || (await chrome.windows.getAll()).some((w) => w.focused)) return;   // a file picker, or a blink between windows
      awayFromChrome = true;
      api.dock();
    }, 500);
  });
  setInterval(checkChrome, 1000);   // Chrome doesn't announce being minimised, so look
  chrome.windows.onRemoved.addListener((id) => { if (id === app.windowId && api.floating) view.doc.defaultView.close(); });

  chrome.windows.onBoundsChanged.addListener((w) => {
    if (w.id === app.windowId && w.state === "minimized") return api.dock();
    if (!floatId || !api.floating) return;
    if (w.id === app.windowId && app.options.follow) api.follow(w);
    else if (w.id === floatId && Date.now() - movedAt > 500) api.learn();
  });
  return api;
}

export function drawFloatButton(app) {
  const floating = app.windows.floating;
  $("float").setAttribute("aria-label", floating ? "Dock beside Chrome" : "Float over Chrome");
  setTip($("float"), floating ? "Dock beside Chrome" : "Float over Chrome\nStays in front of other windows");
  $("float").setAttribute("aria-pressed", floating);
}
