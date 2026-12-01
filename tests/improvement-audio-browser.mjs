// Keep the previous audio check entry point pointed at the current mixer tests.
process.env.STRIKE_URL ??= 'http://127.0.0.1:4189';
process.env.STRIKE_AUDIO_SCOPES ??= 'ui,training';
await import('./phase14-audio-browser.mjs');
