(() => {
  'use strict';

  function setupDisplay(touchMode) {
    const installed = () => navigator.standalone ||
      matchMedia('(display-mode: fullscreen), (display-mode: standalone)').matches;
    const fullscreen = () => document.fullscreenElement || document.webkitFullscreenElement;
    const lockLandscape = async () => {
      try {
        await screen.orientation?.lock?.('landscape');
      } catch {
        // The portrait prompt handles browsers that cannot lock the screen.
      }
    };
    let requesting = false;
    const enter = async () => {
      if (requesting) return;
      requesting = true;
      try {
        const root = document.documentElement;
        const request = root.requestFullscreen || root.webkitRequestFullscreen;
        if (!fullscreen() && !installed() && request) {
          await request.call(root, { navigationUI: 'hide' });
        }
      } catch {
        // The browser may require a fresh tap or may not support page fullscreen.
      } finally {
        if (touchMode()) await lockLandscape();
        requesting = false;
      }
    };
    if (installed() && touchMode()) lockLandscape();
    let triedTouch = false;
    document.addEventListener('click', event => {
      if (triedTouch || event.target.closest('#startPC')) return;
      if (touchMode() || event.target.closest('#start')) {
        triedTouch = true;
        if (!event.target.closest('#fullscreen, #rotateScreen')) enter();
      }
    }, { capture: true });
    document.getElementById('fullscreen').addEventListener('click', enter);
    document.getElementById('rotateScreen').addEventListener('click', enter);

    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('./sw.js').catch(error => {
        console.warn('WARLOOP service worker could not start', error);
      });
    }
  }

  Warloop.setupDisplay = setupDisplay;
})();
