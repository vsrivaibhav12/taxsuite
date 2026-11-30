// Runs in the portal page's own JavaScript world. It only OBSERVES: it tells the extension that the
// page is about to save a generated file (a blob link) so the preparer can send it to TaxSuite. It
// never starts a download, presses a portal button, or changes what the page does.
(() => {
  const SOURCE = 'taxsuite-hook';

  const announce = (url: string, filename: string): void => {
    window.postMessage({ source: SOURCE, type: 'download', url, filename }, window.location.origin);
  };

  const originalAnchorClick = HTMLAnchorElement.prototype.click;
  HTMLAnchorElement.prototype.click = function (this: HTMLAnchorElement) {
    if (this.href.startsWith('blob:') && this.hasAttribute('download')) {
      announce(this.href, this.download);
    }
    return originalAnchorClick.apply(this);
  };

  document.addEventListener(
    'click',
    (event) => {
      const target = event.target instanceof Element ? event.target.closest('a[download]') : null;
      if (target instanceof HTMLAnchorElement && target.href.startsWith('blob:')) {
        announce(target.href, target.download);
      }
    },
    true,
  );
})();
