// Lets our page ask the browser which of its functions are running, to explain
// the slowdowns (src/renderer/js/perf/stacks.js): Chromium only answers a page
// that came with this header. Nothing else is changed, for this page only. If it
// is refused, the slowdowns are recorded all the same, without their functions.
const OURS = /\/dist\/renderer\/index\.html([?#]|$)/;

function allow(session) {
  try {
    session.webRequest.onHeadersReceived({ urls: ['file:///*'], types: ['mainFrame'] }, (d, go) => {
      go(OURS.test(d.url) ? { responseHeaders: { ...d.responseHeaders, 'Document-Policy': ['js-profiling'] } } : {});
    });
  } catch (e) {
    console.warn('stacks', e.message);
  }
}

module.exports = { allow };
