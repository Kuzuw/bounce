; Kaldırınca Bounce'un tarayıcı kaydı da gider (src/web.rs yazar). Güncellemede kalır.
!macro NSIS_HOOK_POSTUNINSTALL
  ${If} $UpdateMode <> 1
    DeleteRegKey HKCU "Software\Clients\StartMenuInternet\Bounce"
    DeleteRegValue HKCU "Software\RegisteredApplications" "Bounce"
    DeleteRegKey HKCU "Software\Classes\BounceURL"
    DeleteRegKey HKCU "Software\Classes\bounce-studio"
  ${EndIf}
!macroend
