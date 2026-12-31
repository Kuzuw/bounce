# Copyright 2026 Kuzuw and Bounce contributors. MPL-2.0, like the tree it changes.
"""The browser's half of the studio bridge (docs/engine/STUDIO.md): button, menu items, import.

Called by prepare.py after look.py, which copies BounceStudio.sys.mjs and the words. Windows only;
elsewhere BounceStudio finds no program and shows nothing.
"""

from look import append, swap

MODULE = 'resource:///modules/BounceStudio.sys.mjs'
GETTERS = 'ChromeUtils.defineESModuleGetters(lazy, {\n'
KNOWS = (GETTERS, f'{GETTERS}  BounceStudio: "{MODULE}",\n')


def button(zen):
    common = zen / 'src/zen/common'
    swap(common / 'moz.build', ('EXTRA_JS_MODULES += [\n    "sys/ZenActorsManager', 'EXTRA_JS_MODULES += [\n    "sys/BounceStudio.sys.mjs",\n    "sys/ZenActorsManager'))
    append(common / 'Components.manifest', f'\ncategory browser-window-delayed-startup {MODULE} BounceStudio.onWindow\n')
    swap(common / 'sys/ZenCustomizableUI.sys.mjs', KNOWS, ('''        defaultPlacements: this.defaultSidebarIcons,
        defaultCollapsed: null,
      },
      true
    );
''', '''        defaultPlacements: this.defaultSidebarIcons,
        defaultCollapsed: null,
      },
      true
    );
    if (lazy.BounceStudio.addButton(CustomizableUIInternal)) {
      // It lands at the end of the list above. Next to the library is its place.
      const icons = this.defaultSidebarIcons;
      icons.splice(1, 0, icons.pop());
    }
'''))
    # The bars of a waveform, from our own hand.
    (zen / 'src/zen/images/bounce-studio.svg').write_text(
        '<svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" fill="context-fill" fill-opacity="context-fill-opacity" viewBox="0 0 18 18">'
        + ''.join(f'<rect x="{x}" y="{9 - tall / 2:g}" width="1.5" height="{tall}" rx=".75"/>' for x, tall in ((1.5, 4.5), (4.875, 9.5), (8.25, 14), (11.625, 8), (15, 4)))
        + '</svg>\n',
        encoding='utf-8', newline='\n')
    append(zen / 'src/zen/images/jar.inc.mn', '        content/browser/zen-images/bounce-studio.svg                            (../../zen/images/bounce-studio.svg)\n')
    append(zen / 'src/browser/themes/shared/zen-icons/icons.css', '''
#bounce-studio-button {
  list-style-image: url("chrome://browser/content/zen-images/bounce-studio.svg") !important;
}
''')


def menus(zen):
    """Zen's library has download menus of its own. The page's and Firefox's menus are filled by BounceStudio."""
    library = zen / 'src/zen/library'
    swap(library / 'ZenLibraryWidget.sys.mjs', KNOWS, ('''          C.showDownloadedFile(new lazy.FileUtils.File(download.target.path)),
      });
    }
''', '''          C.showDownloadedFile(new lazy.FileUtils.File(download.target.path)),
      });
    }
    if (lazy.BounceStudio.takes(download)) {
      items.push({
        l10nId: "bounce-studio-send",
        onClick: () => lazy.BounceStudio.sendDownload(download),
      });
    }
'''))
    show = '<menuitem data-action="show" data-l10n-id="downloads-cmd-show-menuitem-2"/>\n'
    send = '<menuitem data-action="bounce-studio" data-l10n-id="bounce-studio-send"/>\n'
    swap(library / 'sections/ZenLibraryDownloadsSection.mjs', KNOWS, (show, f'{show}        {send}'),
         ('''        return lazy.isBlocked(download);
      default:
        return true;
    }
  }

  #isActionEnabled''', '''        return lazy.isBlocked(download);
      case "bounce-studio":
        return lazy.BounceStudio.takes(download);
      default:
        return true;
    }
  }

  #isActionEnabled'''),
         ('''      case "pause":
        download.cancel()''', '''      case "bounce-studio":
        lazy.BounceStudio.sendDownload(download);
        break;
      case "pause":
        download.cancel()'''))
    # What the media page shows are finished downloads, with a path only.
    swap(library / 'ZenLibraryMediaPreview.mjs', KNOWS, (show, f'{show}          {send}'),
         ('''          case "copy":
            this.#copy(item);
            break;
''', '''          case "copy":
            this.#copy(item);
            break;
          case "bounce-studio":
            lazy.BounceStudio.sendDownload(this.#asDownload(item));
            break;
'''),
         ('''    return this.#menu;
  }
''', '''    this.#menu.querySelector('[data-action="bounce-studio"]').hidden =
      !lazy.BounceStudio.takes(this.#asDownload(this.#menuItem));
    return this.#menu;
  }

  #asDownload(item) {
    return item && { succeeded: true, target: { path: item.path, exists: true } };
  }
'''))


def importer(zen):
    """What Settings > Tarayıcı > Hazırla in the studio left behind, as one more browser to import from."""
    append(zen / 'src/zen/migration/ZenProfileMigrators.sys.mjs', '''
/**
 * Today's Bounce, which opens pages with WebView2. Its settings write bookmarks and history into a
 * folder shaped like a small Chromium profile. There are no passwords in it.
 */
export class BounceProfileMigrator extends ChromeProfileMigrator {
  static get key() {
    return "bounce";
  }

  static get displayNameL10nID() {
    return "bounce-studio-migrator-name";
  }

  static get brandImage() {
    return "chrome://branding/content/about-logo.png";
  }

  _chromeUserDataPathSuffix = "Bounce";

  /** Looked up each time: the studio deletes the folder after a week. */
  async _getChromeUserDataPathIfExists() {
    const path = PathUtils.join(
      Services.dirsvc.get("LocalAppData", Ci.nsIFile).path,
      "io.github.kuzuw.bounce",
      "tasinma"
    );
    return (await IOUtils.exists(path)) ? path : null;
  }
}
''')
    # Takes the place of an empty line, so the patch keeps its line count.
    swap(zen / 'src/browser/components/migration/MigrationUtils-sys-mjs.patch', ('''+  },
+
   InternalTestingProfileMigrator''', '''+  },
+  BounceProfileMigrator: { moduleURI: "resource:///modules/zen/ZenProfileMigrators.sys.mjs", platforms: ["win"] },
   InternalTestingProfileMigrator'''))


def studio(zen):
    button(zen)
    menus(zen)
    importer(zen)
