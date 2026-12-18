// Pixi evaluates Intl?.Segmenter at import time. Install the global binding
// first so its built-in fallback can handle runtimes without Intl.
if (typeof globalThis.Intl === 'undefined') globalThis.Intl = {} as typeof Intl;
