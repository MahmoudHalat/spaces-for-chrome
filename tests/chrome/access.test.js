import test from "node:test";
import assert from "node:assert/strict";
import { ready, startSites, wait } from "./driver.js";
const sites = await startSites();
test.after(() => sites.stop());
const tabs = [["Work", "cyan", ["alpha", "one", "two"]], ["Home", "blue", ["maps"]], ["✅Compare browsers", "orange", ["c1"]], ["🔔Book travel", "red", ["c3"]], ["Research", "purple", ["r1"]]];

for (const look of ["dark", "light"]) {
  test(`${look}: readable and nothing cut off at every width`, async (t) => {
    const { chrome, helper: h } = await ready(sites, { tabs, options: { place: "dock", look }, dark: look === "dark" }); t.after(() => chrome.stop());
    for (const width of [86, 208, 240, 400]) {
      await h.run(`chrome.windows.getCurrent().then(o=>chrome.windows.update(o.id,{width:${width},height:760})).then(()=>1)`); await h.idle(500);
      const got = await h.run(`innerWidth`);
      const spills = await h.run(`[...document.querySelectorAll("body *")].filter(e=>e.offsetParent&&!e.closest("[hidden]")&&getComputedStyle(e).visibility!=="hidden"&&e.getBoundingClientRect().right>innerWidth+1&&!e.closest(".t")).map(e=>e.tagName+"."+(e.className.baseVal??e.className))`);
      assert.deepEqual(spills, [], `${width} px`);
      await h.shot(`${look}-${width}`);
      if (width === 240) assert.equal(got, 240);
    }
    // Contrast of text against the background behind it, in every space colour.
    const low = await h.run(`(async()=>{const c=document.createElement("canvas").getContext("2d",{willReadFrequently:true});c.canvas.width=c.canvas.height=1;
      const over=(colors)=>{c.clearRect(0,0,1,1);for(const x of colors){c.fillStyle=x;c.fillRect(0,0,1,1)}return [...c.getImageData(0,0,1,1).data]};
      const lum=([r,g,b])=>{const f=v=>{v/=255;return v<=.03928?v/12.92:((v+.055)/1.055)**2.4};return .2126*f(r)+.7152*f(g)+.0722*f(b)};
      const v=n=>{const e=document.createElement("i");e.style.color="var("+n+")";document.body.append(e);const x=getComputedStyle(e).color;e.remove();return x};const bad=[];
      for(const [name,hue] of Object.entries({cyan:215,blue:265,purple:300,pink:350,red:25,orange:58,yellow:95,green:155})){document.documentElement.style.setProperty("--hue",hue);await new Promise(r=>setTimeout(r,150));
        for(const [text,backs] of [["--text",[["--high"],["--base"],["--sheet"],["--high","--fill-2"]]],["--quiet",[["--high"],["--base"],["--sheet"],["--high","--fill"]]],["--accent",[["--high"],["--base"],["--sheet"]]],["--ink",[["--card"]]],["--warn",[["--base","--fill","--warn-fill"]]],["--danger",[["--sheet"]]]])for(const back of backs){const b=back.map(v),B=lum(over(b)),T=lum(over([...b,v(text)])),r=(Math.max(B,T)+.05)/(Math.min(B,T)+.05);if(r<4.5)bad.push(name+" "+text+" on "+back.join("+")+" "+r.toFixed(2))}}return bad})()`);
    assert.deepEqual(low, []);
    await h.run(`chrome.windows.getCurrent().then(o=>chrome.windows.update(o.id,{width:240})).then(()=>1)`); await wait(300);
    await h.run(`app.carousel.sync(0);view.doc.getElementById("gear").click()`); await wait(500); await h.shot(`${look}-settings`);
    assert.deepEqual(chrome.errors, []);
  });
}

test("everything can be reached and used from the keyboard", async (t) => {
  const { chrome, helper: h } = await ready(sites, { tabs }); t.after(() => chrome.stop());
  await h.run(`view.doc.getElementById("query").focus()`);
  const seen = [];
  for (let i = 0; i < 40; i++) {
    await h.key("Tab");
    const at = await h.run(`(()=>{const e=view.doc.activeElement;return e===view.doc.body?"":(e.getAttribute("aria-label")||e.title||e.dataset.tip||e.textContent.trim()).split("\\n")[0]})()`);
    if (!at || seen.includes(at) && at === seen[0]) break;
    seen.push(at);
  }
  for (const want of ["Float over Chrome", "Mail", "More for Work", "Alpha", "Unpin Alpha", "Clients", "New tab", "Settings", "Home"]) assert.ok(seen.includes(want), `${want} missing from ${seen.join(", ")}`);
  assert.ok(!seen.includes("Maps"), "spaces off to the side are skipped");
  await h.run(`view.doc.querySelector('.go[title="one"], .go[data-tip="one"]').focus()`); await h.key("Enter"); await h.idle(400);
  assert.equal((await h.look()).title, "one");
  assert.equal(await h.run(`(view.doc.activeElement.title||view.doc.activeElement.dataset.tip)`), "one", "focus stays put after a redraw");
  await h.run(`view.doc.querySelectorAll("#spaces button")[0].focus()`); await h.key("ArrowRight"); await h.key("Enter"); await h.idle(500);
  assert.equal((await h.look()).space, "Home");
  await h.run(`view.doc.getElementById("gear").focus()`); await h.key("Enter"); await wait(200); await h.key("Escape");
  assert.equal(await h.run(`view.doc.activeElement.id`), "gear", "closing settings gives focus back");
});

test("too many spaces become dots, which still work", async (t) => {
  const { chrome, helper: h } = await ready(sites); t.after(() => chrome.stop());
  for (const [n, e] of [["Video", "🎬"], ["Books", "📚"], ["Shop", "🛒"], ["Trips", "✈️"], ["Music", "🎧"]]) await h.run(`import("./lib/state.js").then(S=>app.change(s=>S.addSpace(s,{name:"${n}",icon:"${e}"})))`);
  await h.idle(400);
  const v = await h.run(`(()=>{const b=view.doc.getElementById("spaces");return {dots:b.classList.contains("dots"),fits:b.scrollWidth<=b.clientWidth}})()`);
  assert.deepEqual(v, { dots: true, fits: true });
  await h.shot("dots");
  const dot = (i) => `(view.doc.querySelectorAll("#spaces button")[${i}])`;
  await h.click(dot(6)); await h.idle(700);
  assert.equal((await h.look()).space, "Trips");
  await h.drag(dot(0), dot(4)); await h.idle(500);
  assert.equal((await h.look()).spaces.indexOf("Work"), 4);
  assert.deepEqual(chrome.errors, []);
});
