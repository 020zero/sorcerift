function gameWindow() {
  // The phone frame is same-origin. Other embeds keep their own document and history.
  return window.frameElement?.hasAttribute('data-phone-game') ? window.parent : window;
}

export function replaceGameLocation(url: URL) {
  window.history.replaceState(null, '', url);
  const host = gameWindow();
  if (host !== window) host.history.replaceState(null, '', url);
}

export function gameFullscreenDocument() {
  return gameWindow().document;
}
