import type { Vibration } from './types.js';

/** Only a successful, trusted pointer-up can arm the switch for that tap's native click.
 * The canvas remains the pointer target. No synthetic clicks or delayed vibrations. */
export function webHaptics(canvas: HTMLCanvasElement) {
  let inTap = false;
  let control: HTMLInputElement | undefined;
  let label: HTMLLabelElement | undefined;
  let expires = 0;

  function disarm() {
    if (control) control.disabled = true;
    clearTimeout(expires);
  }

  function attach() {
    if (typeof navigator.vibrate === 'function' || !navigator.maxTouchPoints || !canvas.parentElement) return;
    const input = document.createElement('input');
    if (!('switch' in input)) return;
    label = document.createElement('label');
    label.style.display = 'contents';
    input.type = 'checkbox';
    input.setAttribute('switch', '');
    input.tabIndex = -1;
    input.disabled = true;
    input.setAttribute('aria-hidden', 'true');
    input.style.cssText = 'position:fixed;left:-100px;top:0;opacity:0;pointer-events:none';
    canvas.before(label);
    label.append(canvas, input);
    control = input;
    input.addEventListener('change', disarm);
    label.addEventListener('click', event => {
      if (!event.isTrusted) disarm();
      if (event.target === input) event.stopPropagation();
    });
  }

  return {
    attach,
    /** True when taps vibrate through the hidden switch: that needs the tap's own native click to reach it. */
    get needsClick() { return !!control; },
    dispose() {
      disarm();
      if (label && canvas.parentElement === label) label.replaceWith(canvas);
      label = control = undefined;
    },
    pointer(event: PointerEvent, dispatch: () => void) {
      if (event.type === 'pointerdown' || event.type === 'pointercancel') disarm();
      inTap = event.isTrusted && event.isPrimary && event.type === 'pointerup';
      try { dispatch(); } finally { inTap = false; }
    },
    vibrate(type: Vibration, ms?: number) {
      try {
        if (typeof navigator.vibrate === 'function') {
          navigator.vibrate(ms ?? { light: 10, medium: 30, heavy: 60 }[type]);
        } else if (control && inTap && (ms === 25 || ms === 40)) {
          control.disabled = false;
          // A cancelled click must never arm the next gesture.
          clearTimeout(expires);
          expires = window.setTimeout(disarm, 400);
        }
      } catch { /* Optional device capability. */ }
    },
  };
}
