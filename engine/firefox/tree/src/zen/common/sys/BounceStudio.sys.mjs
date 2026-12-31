/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

/**
 * The browser's half of the bridge to Bounce Studio (docs/engine/STUDIO.md, section 3):
 * a button that opens it, and menu items that hand it a link or a downloaded file.
 * Windows only. Without the studio nothing of this is shown.
 *
 * The program is started directly, with a list of arguments and no shell, and only by a click.
 * The one thing a web page can influence is the link that was clicked.
 */

import { AppConstants } from "resource://gre/modules/AppConstants.sys.mjs";

const lazy = {};

ChromeUtils.defineESModuleGetters(lazy, {
  WindowsRegistry: "resource://gre/modules/WindowsRegistry.sys.mjs",
});

const BUTTON = "bounce-studio-button";
const AREA = "zen-sidebar-foot-buttons";
const COMMAND = "Software\\Classes\\bounce-studio\\shell\\open\\command";
/** What the studio takes, the same rules as in core/src/gate.rs. */
const LINK = /^https?:\/\/[\p{L}\p{N}][^\s\p{Cc}"<>\\]*$/u;
const PATH = /^[A-Za-z]:(?:\\[^\p{Cc}"*/:<>?|\\]+)+$/u;
const FILE = /[^\\]\.(?:wav|mp3|flac|aiff?|ogg|m4a|png|jpe?g|webp)$/i;
/** A path cannot climb up, and Windows would drop a dot or space at the end of a name. */
const ODD = /[. ](?:\\|$)/;

function fileAt(path) {
  const file = Cc["@mozilla.org/file/local;1"].createInstance(Ci.nsIFile);
  file.initWithPath(path);
  return file;
}

/**
 * Puts "Send to Bounce Studio" after another item and shows it when there is something to send.
 *
 * @param {Element} menu
 * @param {string} after - Selector of the item it follows
 * @param {any} thing - What a click sends, falsy to hide the item
 * @param {Function} send
 */
function offer(menu, after, thing, send) {
  let item = menu.querySelector(".bounce-studio-send");
  if (!item) {
    item = menu.ownerDocument.createXULElement("menuitem");
    item.className = "bounce-studio-send";
    item.setAttribute("data-l10n-id", "bounce-studio-send");
    item.addEventListener("command", () => item.send());
    menu.querySelector(after).after(item);
  }
  item.hidden = !thing || !BounceStudio.program;
  item.send = item.hidden ? () => {} : () => send(thing);
}

let made = false;

export const BounceStudio = {
  /** @returns {nsIFile|null} The studio's program, looked up each time: it may come and go. */
  get program() {
    if (AppConstants.platform != "win") {
      return null;
    }
    const written = lazy.WindowsRegistry.readRegKey(
      Ci.nsIWindowsRegKey.ROOT_KEY_CURRENT_USER,
      COMMAND,
      ""
    );
    const paths = [
      /^"([^"]+)"/.exec(written)?.[1],
      `${Services.dirsvc.get("LocalAppData", Ci.nsIFile).path}\\Bounce\\bounce.exe`,
    ];
    for (const path of paths) {
      try {
        if (PATH.test(path) && !ODD.test(path) && /\.exe$/i.test(path)) {
          const file = fileAt(path);
          if (file.isFile()) {
            return file;
          }
        }
      } catch {
        // Not there: isFile() throws.
      }
    }
    return null;
  },

  /** @returns {string|null} The address as the studio takes it, null when it would refuse it. */
  link(url) {
    const { protocol, href } = URL.parse(url) ?? {};
    return ["http:", "https:"].includes(protocol) &&
      href.length <= 8000 &&
      LINK.test(href)
      ? href
      : null;
  },

  /** @returns {string|null} The full path of a finished song or picture, null for anything else. */
  file(download) {
    const path = download?.target?.path;
    return download?.succeeded &&
      !download.deleted &&
      download.target.exists &&
      typeof path == "string" &&
      path.length <= 1000 &&
      PATH.test(path) &&
      FILE.test(path) &&
      !ODD.test(path)
      ? path
      : null;
  },

  /** Whether a menu should offer to send this download. */
  takes(download) {
    return !!this.file(download) && !!this.program;
  },

  open() {
    this.run([]);
  },

  sendLink(url) {
    const link = this.link(url);
    if (link) {
      this.run(["--al", link]);
    }
  },

  sendDownload(download) {
    const path = this.file(download);
    if (path) {
      this.run(["--al", path]);
    }
  },

  /** @param {string[]} args Checked by the callers above; nobody else calls this. */
  run(args) {
    const { program } = this;
    if (!program) {
      return;
    }
    try {
      const process = Cc["@mozilla.org/process/util;1"].createInstance(
        Ci.nsIProcess
      );
      process.init(program);
      process.noShell = true;
      process.runw(false, args, args.length);
    } catch (ex) {
      console.error("Bounce Studio did not start:", ex);
    }
  },

  /**
   * Called while the toolbars are being set up, so an error here must stay here.
   *
   * @param {object} toolbars - CustomizableUI, or its inside when it is not ready yet
   * @returns {boolean} Whether the button was made now
   */
  addButton(toolbars) {
    if (made) {
      return false;
    }
    try {
      made =
        !!this.program &&
        !!toolbars.createWidget({
          id: BUTTON,
          l10nId: BUTTON,
          defaultArea: AREA,
          onCommand: () => this.open(),
        });
    } catch (ex) {
      console.error(ex);
    }
    return made;
  },

  /** Every new browser window. */
  onWindow(win) {
    if (AppConstants.platform != "win") {
      return;
    }
    // The studio may have been installed since the start.
    this.addButton(win.CustomizableUI);
    win.addEventListener("popupshowing", event => {
      if (event.defaultPrevented) {
        return;
      }
      if (event.target.id == "contentAreaContextMenu") {
        const { onLink, linkURL, onTextInput } = win.gContextMenu ?? {};
        // Away from links the page itself goes, so that its video can be downloaded.
        const url = onLink ? linkURL : win.gBrowser?.currentURI?.spec;
        offer(
          event.target,
          "#context-copylink",
          !onTextInput && this.link(url),
          link => this.sendLink(link)
        );
      } else if (event.target.id == "downloadsContextMenu") {
        const row = win.DownloadsView?.richListBox?.selectedItem;
        const download = row && win.DownloadsView.itemForElement(row)?.download;
        offer(
          event.target,
          ".downloadShowMenuItem",
          this.file(download) && download,
          one => this.sendDownload(one)
        );
      }
    });
  },
};
