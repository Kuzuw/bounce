// Copyright 2025 The Helium Authors
// Copyright 2026 Kuzuw and Bounce contributors
// You can use, redistribute, and/or modify this source code under
// the terms of the GPL-3.0 license that can be found in the LICENSE file.

/**
 * @fileoverview Everything Bounce may download by itself, one switch each.
 * Replaces Helium's page about its servers, which Bounce does not have.
 */

import '../controls/settings_toggle_button.js';
import '../settings_page/settings_subpage.js';
import '../settings_shared.css.js';

import {loadTimeData} from 'chrome://resources/js/load_time_data.js';
import {PolymerElement} from 'chrome://resources/polymer/v3_0/polymer/polymer_bundled.min.js';

import {SettingsViewMixin} from '../settings_page/settings_view_mixin.js';

import {getTemplate} from './services_page.html.js';

const SettingsHeliumServicesPageElementBase = SettingsViewMixin(PolymerElement);

export class SettingsHeliumServicesPageElement extends
    SettingsHeliumServicesPageElementBase {
  static get is() {
    return 'settings-helium-services-page';
  }

  static get template() {
    return getTemplate();
  }

  static get properties() {
    return {
      // Only builds that carry an update key can update themselves.
      updatesAvailable_: {
        type: Boolean,
        value: () => loadTimeData.getBoolean('bounceUpdatesAvailable'),
      },
    };
  }

  declare private updatesAvailable_: boolean;

  override focusBackButton() {
    this.shadowRoot!.querySelector('settings-subpage')!.focusBackButton();
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'settings-helium-services-page': SettingsHeliumServicesPageElement;
  }
}

customElements.define(
    SettingsHeliumServicesPageElement.is, SettingsHeliumServicesPageElement);
