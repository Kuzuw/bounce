// The studio bridge with a pretend browser around it:  node engine/firefox/test/studio.test.mjs
import assert from "node:assert";
import { readFileSync } from "node:fs";

const source = readFileSync(
  new URL("../tree/src/zen/common/sys/BounceStudio.sys.mjs", import.meta.url),
  "utf8"
).replace(/^import .*AppConstants.*$/m, "const { AppConstants } = globalThis;");

/** The real thing knows `Services`, `Cc` and friends as globals; here they only write down what happens. */
async function browser({ platform = "win", key, disk = [] }) {
  const started = [];
  let looked = 0;
  Object.assign(globalThis, {
    AppConstants: { platform },
    ChromeUtils: {
      defineESModuleGetters: lazy =>
        (lazy.WindowsRegistry = { readRegKey: () => (looked++, key) }),
    },
    Ci: { nsIWindowsRegKey: {} },
    Services: { dirsvc: { get: () => ({ path: "C:\\Users\\Su\\AppData\\Local" }) } },
    Cc: {
      "@mozilla.org/file/local;1": {
        createInstance: () => ({
          initWithPath(path) {
            this.path = path;
          },
          isFile() {
            if (!disk.includes(this.path)) {
              throw new Error("NS_ERROR_FILE_NOT_FOUND");
            }
            return true;
          },
        }),
      },
      "@mozilla.org/process/util;1": {
        createInstance: () => ({
          init(file) {
            this.file = file;
          },
          runw(blocking, args, count) {
            assert(!blocking && this.noShell === true && count === args.length);
            started.push([this.file.path, ...args]);
          },
        }),
      },
    },
  });
  const url = `data:text/javascript;charset=utf-8,${encodeURIComponent(`${source}\n// ${Math.random()}`)}`;
  const { BounceStudio } = await import(url);
  return { BounceStudio, started, looked: () => looked };
}

const HOME = "C:\\Users\\Su\\AppData\\Local\\Bounce\\bounce.exe";
const OTHER = "D:\\Müzik Dosyaları\\bounce.exe";
const knock = path => `"${path}" --kapi "%1"`;
const done = path => ({ succeeded: true, target: { path, exists: true } });

// Where the program is.
for (const [key, disk, expected] of [
  [knock(OTHER), [OTHER, HOME], OTHER],
  [knock(OTHER), [HOME], HOME],
  [undefined, [HOME], HOME],
  [undefined, [], undefined],
  [`${OTHER} --kapi "%1"`, [OTHER], undefined],
  [knock("\\\\sunucu\\pay\\bounce.exe"), ["\\\\sunucu\\pay\\bounce.exe"], undefined],
  [knock("C:\\a\\..\\bounce.exe"), ["C:\\a\\..\\bounce.exe"], undefined],
  [knock("C:\\bounce.bat"), ["C:\\bounce.bat"], undefined],
  [knock("bounce.exe"), ["bounce.exe"], undefined],
]) {
  assert.equal((await browser({ key, disk })).BounceStudio.program?.path, expected, String(key));
}

const { BounceStudio, started } = await browser({ key: knock(OTHER), disk: [OTHER] });

BounceStudio.open();
assert.deepEqual(started.pop(), [OTHER]);

// Links: http(s) only, and nothing that could end an argument.
for (const [url, sent] of [
  ["https://soundcloud.com/a/b?x=1&y=2#z", "https://soundcloud.com/a/b?x=1&y=2#z"],
  ["https://a.com/şarkı adı", "https://a.com/%C5%9Fark%C4%B1%20ad%C4%B1"],
  ['https://a.com/" --kapi "', "https://a.com/%22%20--kapi%20%22"],
]) {
  BounceStudio.sendLink(url);
  assert.deepEqual(started.pop(), [OTHER, "--al", sent]);
}
for (const url of [
  "", undefined, "--kapi", "javascript:alert(1)", "file:///C:/a.wav", "data:text/html,a", "ftp://a.com/", "mailto:a@b.c",
  "bounce-studio:x", "C:\\a.wav", "https://a.com/?q=\\", `https://a.com/${"a".repeat(8000)}`,
]) {
  BounceStudio.sendLink(url);
  assert.equal(started.length, 0, url);
}

// Files: finished songs and pictures on this computer.
for (const path of ["C:\\İndirilenler\\gece döngüsü.WAV", "D:\\kapak.jpeg", "C:\\a b\\it's (1).mp3"]) {
  assert(BounceStudio.takes(done(path)), path);
  BounceStudio.sendDownload(done(path));
  assert.deepEqual(started.pop(), [OTHER, "--al", path]);
}
for (const download of [
  null, {}, { ...done("C:\\a.wav"), succeeded: false }, { ...done("C:\\a.wav"), deleted: true },
  { succeeded: true, target: { path: "C:\\a.wav", exists: false } },
  ...[
    "C:\\a.exe", "C:\\a.wav.lnk", "C:\\.wav", "a.wav", "C:a.wav", "\\\\sunucu\\pay\\a.wav", "\\\\?\\C:\\a.wav", "C:\\x\\..\\a.wav",
    "C:\\a.txt:b.wav", 'C:\\a".wav', "C:\\a\n.wav", "C:/a.wav", "/tmp/a.wav", "C:\\x \\a.wav",
  ].map(done),
]) {
  assert(!BounceStudio.takes(download), JSON.stringify(download));
  BounceStudio.sendDownload(download);
  assert.equal(started.length, 0);
}

/** A menu with just enough of a document to hold one more item. */
function menu(id) {
  let added = null;
  return {
    id,
    ownerDocument: {
      createXULElement: () => ({
        attributes: {},
        setAttribute(name, value) {
          this.attributes[name] = value;
        },
        addEventListener(_, click) {
          this.click = click;
        },
      }),
    },
    querySelector: selector =>
      selector == ".bounce-studio-send" ? added : { after: item => ((added = item), (added.place = selector)) },
  };
}

function pretendWindow() {
  const made = [];
  return {
    made,
    CustomizableUI: { createWidget: widget => made.push(widget) },
    addEventListener(type, listener) {
      assert.equal(type, "popupshowing");
      this.show = target => (listener({ target, defaultPrevented: false }), target.querySelector(".bounce-studio-send"));
    },
  };
}

// The button is made once, the menus follow what was clicked.
{
  const win = pretendWindow();
  BounceStudio.onWindow(win);
  BounceStudio.onWindow({ ...pretendWindow(), CustomizableUI: null });
  assert.equal(win.made.length, 1);
  win.made[0].onCommand({ target: "a page cannot say what to run" });
  assert.deepEqual(started.pop(), [OTHER]);

  const page = menu("contentAreaContextMenu");
  win.gContextMenu = { onLink: true, linkURL: "https://a.com/x" };
  const item = win.show(page);
  assert(item.hidden === false && item.place == "#context-copylink" && item.attributes["data-l10n-id"] == "bounce-studio-send");
  item.click();
  assert.deepEqual(started.pop(), [OTHER, "--al", "https://a.com/x"]);
  for (const other of [{ onLink: true, linkURL: "mailto:a@b.c" }, { onLink: false, linkURL: "https://a.com/" }, null]) {
    win.gContextMenu = other;
    assert(win.show(page) === item && item.hidden);
    item.click();
    assert.equal(started.length, 0);
  }

  const downloads = menu("downloadsContextMenu");
  win.DownloadsView = { richListBox: { selectedItem: 1 }, itemForElement: () => ({ download: done("C:\\a.mp3") }) };
  assert.equal(win.show(downloads).hidden, false);
  win.DownloadsView.itemForElement = () => ({ download: done("C:\\a.zip") });
  assert(win.show(downloads).hidden);
  assert.equal(win.show(menu("something-else")), null);
}

// Without the studio, and on a Mac, nothing is shown. A Mac does not even look for a registry.
for (const options of [{}, { platform: "macosx", key: knock(OTHER), disk: [OTHER, HOME] }]) {
  const { BounceStudio, started, looked } = await browser(options);
  const win = pretendWindow();
  BounceStudio.onWindow(win);
  assert(!BounceStudio.addButton(win.CustomizableUI) && !win.made.length && !BounceStudio.takes(done("C:\\a.mp3")));
  BounceStudio.open();
  assert(!started.length);
  if (options.platform) {
    assert(!looked() && !win.show);
  } else {
    win.gContextMenu = { onLink: true, linkURL: "https://a.com/x" };
    assert(win.show(menu("contentAreaContextMenu")).hidden);
  }
}

// An error while the toolbars are set up stays inside.
{
  const { BounceStudio } = await browser({ disk: [HOME] });
  const { error } = console;
  console.error = () => {};
  assert.equal(BounceStudio.addButton({ createWidget() { throw new Error("no"); } }), false);
  console.error = error;
  assert.equal(BounceStudio.addButton({ createWidget: () => "bounce-studio-button" }), true);
}
console.log("Studio bridge: all fine");
