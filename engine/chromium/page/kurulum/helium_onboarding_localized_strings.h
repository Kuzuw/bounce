// Copyright 2026 Kuzuw and Bounce contributors. GPL-3.0-only, see LICENSE.

#ifndef COMPONENTS_HELIUM_ONBOARDING_HELIUM_ONBOARDING_LOCALIZED_STRINGS_H_
#define COMPONENTS_HELIUM_ONBOARDING_HELIUM_ONBOARDING_LOCALIZED_STRINGS_H_

#include "chrome/grit/generated_resources.h"
#include "ui/base/webui/web_ui_util.h"

namespace helium_onboarding {

// The page brings its own words (js/words.js). The array can't be empty.
inline constexpr webui::LocalizedString kLocalizedStrings[] = {
    {"title", IDS_HELIUM_ONBOARDING_PAGE_TITLE},
};

}  // namespace helium_onboarding

#endif  // COMPONENTS_HELIUM_ONBOARDING_HELIUM_ONBOARDING_LOCALIZED_STRINGS_H_
