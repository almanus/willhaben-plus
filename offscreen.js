// Willhaben Plus — offscreen document
// Service workers can't use navigator.geolocation, so background.js opens this
// page (reason: GEOLOCATION) just long enough to read the current position.
chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg.target !== 'offscreen' || msg.action !== 'geolocate') return false;
  navigator.geolocation.getCurrentPosition(
    pos => sendResponse({ ok: true, lat: pos.coords.latitude, lon: pos.coords.longitude, acc: pos.coords.accuracy }),
    err => sendResponse({ ok: false, error: err.message || 'Standort nicht verfügbar' }),
    { enableHighAccuracy: false, timeout: 15000, maximumAge: 10 * 60 * 1000 },
  );
  return true;
});
