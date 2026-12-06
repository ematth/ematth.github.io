// Shared navigation, smooth cross-page + audio fade-out transitions, and sound state sync
(function () {
  const STORAGE_KEY = 'ematth_sound_on';
  let isNavigating = false;

  // Trigger smooth page-enter fade on initial render
  document.body.classList.add('page-entering');
  requestAnimationFrame(() => {
    requestAnimationFrame(() => {
      document.body.classList.remove('page-entering');
    });
  });

  // Clean up transition classes if page is restored from mobile/desktop bfcache (Back/Forward button)
  window.addEventListener('pageshow', (e) => {
    isNavigating = false;
    document.body.classList.remove('page-leaving', 'page-entering');
    if (e.persisted && window.EmatthAudio && typeof window.EmatthAudio.resumeFromBfcache === 'function') {
      window.EmatthAudio.resumeFromBfcache();
    }
  });

  function getSoundPref() {
    const saved = sessionStorage.getItem(STORAGE_KEY);
    return saved === null ? true : saved === 'true';
  }

  function setSoundPref(val) {
    sessionStorage.setItem(STORAGE_KEY, String(Boolean(val)));
    window.dispatchEvent(new CustomEvent('ematth:soundchange', { detail: { audioOn: Boolean(val) } }));
  }

  window.EmatthSite = {
    getSoundPref,
    setSoundPref,
    navigateSmoothly
  };

  function syncSoundControls() {
    const on = getSoundPref();
    const isHome = document.body.dataset.page === 'home';
    const dot = document.getElementById('nav-dot');
    const btn = document.getElementById('rd-sound');
    const label = document.getElementById('rd-sound-label');

    if (dot) {
      dot.classList.toggle('active', on && isHome);
    }
    if (btn && label) {
      btn.setAttribute('aria-pressed', String(on));
      label.textContent = on ? 'Sound On' : 'Sound Off';
    }
  }

  function navigateSmoothly(href, clickedLink) {
    if (isNavigating) return;
    isNavigating = true;

    // Immediately move active nav underline for instant tactile feedback
    if (clickedLink && clickedLink.classList && clickedLink.classList.contains('nav-link')) {
      document.querySelectorAll('.site-nav .nav-link').forEach((el) => {
        if (el === clickedLink) el.setAttribute('aria-current', 'page');
        else el.removeAttribute('aria-current');
      });
    }

    document.body.classList.add('page-leaving');

    // Smoothly fade out the Web Audio demo synth before unloading the page
    const audioActive = window.EmatthAudio && typeof window.EmatthAudio.fadeOutForNavigation === 'function' && window.EmatthAudio.isPlaying();
    const fadeMs = audioActive ? 320 : 200;

    if (audioActive) {
      const dot = document.getElementById('nav-dot');
      if (dot) dot.classList.remove('active');
      window.EmatthAudio.fadeOutForNavigation(fadeMs);
    }

    setTimeout(() => {
      window.location.href = href;
    }, fadeMs);
  }

  function shouldInterceptLink(a, e) {
    if (!a || !a.href) return false;
    if (e.defaultPrevented || e.button !== 0) return false;
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return false;
    if (a.target && a.target !== '_self') return false;
    if (a.hasAttribute('download')) return false;

    let url;
    try {
      url = new URL(a.href, window.location.href);
    } catch (_) {
      return false;
    }

    if (url.origin !== window.location.origin) return false;
    if (/\.pdf$/i.test(url.pathname)) return false;

    // Same-page hash navigation stays native
    if (url.pathname === window.location.pathname && url.search === window.location.search) {
      return false;
    }

    return true;
  }

  document.addEventListener('DOMContentLoaded', () => {
    const btn = document.getElementById('rd-sound');
    if (btn) {
      btn.addEventListener('click', () => {
        const next = !getSoundPref();
        setSoundPref(next);
        syncSoundControls();
        if (next && document.body.dataset.page !== 'home') {
          navigateSmoothly('index.html', document.querySelector('.site-nav a[href="index.html"]'));
        }
      });
    }

    // Intercept internal links (header nav, brand, Selected Work, Writing, Archive versions)
    // so both the page transition and demo sound fade-out complete smoothly before unload.
    document.addEventListener('click', (e) => {
      const a = e.target.closest('a[href]');
      if (!shouldInterceptLink(a, e)) return;
      e.preventDefault();
      navigateSmoothly(a.href, a);
    });

    syncSoundControls();
    window.addEventListener('ematth:soundchange', syncSoundControls);
  });
})();
