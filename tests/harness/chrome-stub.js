// A stand-in for the chrome.* APIs, shared by every frame of the harness: the
// fake site page (content scripts), the hidden background frame and the
// extension window. Messages travel between them the way Chrome delivers them.
(function () {
  const hub = window.top.__hub || (window.top.__hub = { contexts: [], store: {}, log: [] });
  const role = window === window.top ? "content" : window.name === "bg" ? "bg" : "ext";
  const mine = [];
  hub.contexts.push({ role, list: mine, win: window });
  const clone = (value) => (value === undefined ? value : JSON.parse(JSON.stringify(value)));

  function deliver(roles, message) {
    return new Promise((resolve, reject) => {
      setTimeout(() => {
        const targets = hub.contexts.filter(
          (context) => roles.includes(context.role) && context.win !== window && !context.win.closed
        );
        const listeners = targets.flatMap((context) => context.list);
        if (!listeners.length) {
          reject(new Error("Could not establish connection. Receiving end does not exist."));
          return;
        }

        let answered = false;
        let keepOpen = false;
        for (const listener of listeners) {
          const result = listener(clone(message), {}, (response) => {
            if (!answered) {
              answered = true;
              resolve(clone(response));
            }
          });
          keepOpen = keepOpen || result === true;
        }
        if (!keepOpen && !answered) {
          resolve(undefined);
        }
      }, 0);
    });
  }

  window.chrome = {
    runtime: {
      sendMessage: (message) => deliver(["bg", "ext"], message),
      onMessage: { addListener: (listener) => mine.push(listener) },
      // The window is a wrapper page in this folder. Everything else is a real
      // file of the extension, two folders up.
      getURL: (path) => (path.startsWith("popup.html") ? path : `../../${path}`)
    },
    tabs: {
      sendMessage: (tabId, message) => deliver(["content"], message),
      // A search for the site's tabs finds what the test put in hub.siteTabs.
      query: async (info) =>
        info?.url
          ? hub.siteTabs || []
          : hub.offSite
          ? [{ id: 1, url: "https://example.com/" }]
          : [
              {
                id: 1,
                // The tab is on the page the test site shows, so a sign-in
                // page looks like one to the window too.
                url: `https://www.finddoctors.gov.gr/p-appointment/${
                  window.top.location.hash || "#/patients/main-menu"
                }`
              }
            ],
      create: async (options) => hub.log.push(`tabs.create ${options.url}`),
      update: async (tabId, options) =>
        hub.log.push(`tabs.update ${tabId} ${JSON.stringify(options)}`)
    },
    storage: {
      local: {
        get: async (key) => ({ [key]: clone(hub.store[key]) }),
        set: async (values) => {
          hub.writes = (hub.writes || 0) + 1;
          Object.assign(hub.store, clone(values));
        }
      }
    }
  };
})();
