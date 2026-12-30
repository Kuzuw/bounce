// "Verilerimi satma, paylaşma" isteği (globalprivacycontrol.org). Uyan siteler takip onayını kapalı sayar.
try { Object.defineProperty(Navigator.prototype, 'globalPrivacyControl', { get: () => true, configurable: true, enumerable: true }); } catch { /* sayfa izin vermiyorsa başlık yine gider */ }
