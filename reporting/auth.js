/* Staff PIN: <shared base PIN><your initials>, e.g. 12345678js. Only a salted hash of the base PIN is stored.
   This keeps casual users out of the staff area; it is not protection against someone who can copy the tablet's files. */
(function () {
  const b64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
  const enc = new TextEncoder();
  const KEY = 'ms-reporting-lock';
  const A = MS.auth = { session: null };

  async function hashOf(basePin) {
    const p = MS.pin;
    const key = await crypto.subtle.importKey('raw', enc.encode(basePin), 'PBKDF2', false, ['deriveBits']);
    const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', salt: b64(p.salt), iterations: p.iterations, hash: 'SHA-256' }, key, 256);
    return btoa(String.fromCharCode(...new Uint8Array(bits)));
  }
  function lockState() { try { return JSON.parse(localStorage.getItem(KEY)) || { fails: 0, until: 0 }; } catch (e) { return { fails: 0, until: 0 }; } }
  function saveLock(s) { try { localStorage.setItem(KEY, JSON.stringify(s)); } catch (e) { /* ignore */ } }
  A.lockedForSeconds = () => Math.max(0, Math.ceil((lockState().until - Date.now()) / 1000));

  A.unlock = async function (input) {
    const cfg = MS.config, p = MS.pin;
    if (!crypto.subtle) return { ok: false, message: 'This browser cannot check PINs here (it must be opened from the installed shortcut).' };
    const wait = A.lockedForSeconds();
    if (wait) return { ok: false, message: `Too many tries. Wait ${wait} seconds.` };
    input = (input || '').trim();
    const base = input.slice(0, p.length), suffix = input.slice(p.length).toLowerCase();
    let ok = /^\d+$/.test(base) && /^[a-z]{2,4}$/.test(suffix) && (await hashOf(base)) === p.hash;
    let person = null;
    if (ok && cfg.staff.length) { person = cfg.staff.find(s => s.suffix.toLowerCase() === suffix); ok = !!person; }
    if (!ok) {
      const s = lockState(); s.fails += 1;
      const locked = s.fails >= cfg.maxFailedPins;
      if (locked) { s.fails = 0; s.until = Date.now() + cfg.lockoutSeconds * 1000; }
      saveLock(s);
      return { ok: false, message: locked ? `Too many tries. Wait ${cfg.lockoutSeconds} seconds.` : "That PIN didn't work. Type the PIN followed by your initials." };
    }
    saveLock({ fails: 0, until: 0 });
    A.session = { by: suffix, name: person ? person.name : suffix };
    return { ok: true };
  };
  A.lock = () => { A.session = null; };
  A.by = () => (A.session ? A.session.by : 'unknown');
})();
