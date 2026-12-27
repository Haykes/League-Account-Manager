import type { LoginStep } from "./api";

// These symbols are decorative. Text and the progressbar carry the state to assistive technology.
const symbols = {
  check: '<path pathLength="1" d="m4 12 5 5L20 6"/>',
  error: '<path d="M5 5 19 19M19 5 5 19"/>',
  info: '<path d="M12 5v.1M12 10v9" stroke-width="3"/>',
  closeLeague: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="m9 9 6 6m0-6-6 6"/>',
  openClient: '<rect x="2.5" y="4" width="19" height="13" rx="2"/><path d="M12 17v4M7 21h10"/>',
  signOut: '<path d="M9 4H4v16h5M8 12h13m-5-5 5 5-5 5"/>',
  signIn: '<path d="M14 4h6v16h-6M2 12h13m-5-5 5 5-5 5"/>',
  verification: '<path d="m12 2 9 4v6q-1 6-9 10-8-4-9-10V6zm-4 9 3 3 5-5"/>',
  focus: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M4 9h16"/>',
  type: '<rect x="2" y="5" width="20" height="14" rx="2"/><path d="M8 15h8M6 9h.1m3.9 0h.1m3.9 0h.1m3.9 0h.1"/>',
  launchGame: '<path fill="currentColor" d="m6 4 13 8-13 8Z"/>',
  updating: '<path d="M20 5v6h-6M4 19v-6h6M5 9a7 7 0 0 1 14 1M5 14a7 7 0 0 0 14 1"/>',
  done: '<path d="m4 12 5 5L20 6"/>',
} satisfies Record<LoginStep | "check" | "error" | "info", string>;

export function loginIcon(kind: keyof typeof symbols): string {
  return `<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"
    stroke-linecap="round" stroke-linejoin="round">${symbols[kind]}</svg>`;
}

let serial = 0;

// One coordinate system for the rings, beams and particles. Each overlay has
// unique SVG paint IDs, even when a second sign-in follows a cancelled one.
export function loginFrame(): string {
  const id = "login-frame-" + ++serial;
  const spark = '<path d="M0 -11Q1 -1 9 0Q1 1 0 11Q-1 1 -9 0Q-1 -1 0 -11" fill="#ffffec"/>';
  // Two glints per flight. Only the local transform and opacity change each frame.
  const stars = Array.from({length:12}, (_, i) => {
    const direction = i%2 ? 1 : -1;
    const x = 120 + direction * (102 + (i*37)%140);
    const y = 56 + (i*53)%140;
    const scale = [.22,.32,.26,.41,.3][i%5];
    return `<g transform="translate(${x} ${y}) scale(${scale})"><g class="login-star"
      style="animation-duration:${2450 + i*147}ms;animation-delay:-${i*671}ms">
      ${spark}<g transform="translate(${direction*(42 + i*4)} ${i%3 ? -61 : 54}) scale(.53)" opacity=".74">${spark}</g>
    </g></g>`;
  }).join("");
  const wing = (mirror:boolean) => `
    <g ${mirror?'transform="translate(240 0) scale(-1 1)"':""}>
      <path d="M-166 120H11L35 96M11 120L35 144" stroke="url(#${id}-thread)" stroke-width="1.25"/>
      <path d="M-155 87Q-86 149 11 120Q-71 116 -116 145" stroke="url(#${id}-thread)" stroke-width=".8" opacity=".48"/>
      <g class="login-stream">
        <path d="M-176 120H-148" stroke="url(#${id}-trail)" stroke-width="2.6"/>
        <path d="M-151 120H-148" stroke="#fffbe4" stroke-width="3.6" stroke-linecap="round"/>
      </g>
      <path d="M-63 120l6-4 6 4-6 4z" fill="#e1bd79"/>
      <path d="M-10 120 8 103 25 120 8 137Z" stroke="#ffe0a2" stroke-width="1.2" fill="#081723"/>
      <path d="M-1 120 8 111 17 120 8 129Z" fill="var(--beam)"/>
      <circle cx="8" cy="120" r="3" fill="#fffde1"/>
    </g>`;
  return `<svg class="login-frame" viewBox="0 0 240 240" fill="none" aria-hidden="true">
    <defs>
      <linearGradient id="${id}-sun" x1="0" x2=".8" y1="0" y2="1">
        <stop stop-color="#fff5c3"/><stop offset=".37" stop-color="#d8ac5e"/>
        <stop offset=".74" stop-color="#f9de9d"/><stop offset="1" stop-color="#a5773b"/>
      </linearGradient>
      <linearGradient id="${id}-trace" gradientUnits="userSpaceOnUse" x1="38" y1="39" x2="202" y2="86">
        <stop stop-color="var(--beam)" stop-opacity="0"/><stop offset=".55" stop-color="var(--beam)" stop-opacity=".68"/>
        <stop offset=".87" stop-color="var(--beam)"/><stop offset="1" stop-color="#fffdeb"/>
      </linearGradient>
      <linearGradient id="${id}-thread" x1="0" x2="1">
        <stop stop-color="#ecc986" stop-opacity="0"/><stop offset="1" stop-color="#ffe2a1"/>
      </linearGradient>
      <linearGradient id="${id}-trail" gradientUnits="userSpaceOnUse" x1="-176" x2="-148" y1="120" y2="120">
        <stop stop-color="var(--beam)" stop-opacity="0"/><stop offset=".84" stop-color="var(--beam)"/>
      </linearGradient>
    </defs>
    ${stars}
    <path d="M120 8 232 120 120 232 8 120Z" stroke="url(#${id}-sun)" stroke-width="1.2" opacity=".85"/>
    <circle cx="120" cy="120" r="97" stroke="#f4d189" stroke-opacity=".33" stroke-width=".85"/>
    ${wing(false)}${wing(true)}
    <path d="m120 1 12 12-12 12-12-12Zm0 214 12 12-12 12-12-12Z"
      stroke="url(#${id}-sun)" stroke-width="1.35" fill="#0b1821"/>
    <path d="m120 7 6 6-6 6-6-6ZM120 221l6 6-6 6-6-6Z" fill="url(#${id}-sun)"/>
    <g class="login-ticks" stroke="#ebcf90">
      <circle cx="120" cy="120" r="89.5" pathLength="60" stroke-width="3"
        stroke-dasharray=".11 .89" stroke-dashoffset=".055" opacity=".46"/>
      <circle cx="120" cy="120" r="91.5" pathLength="12" stroke-width="7"
        stroke-dasharray=".038 .962" stroke-dashoffset=".019" opacity=".9"/>
    </g>
    <circle cx="120" cy="120" r="82" stroke="var(--beam)" stroke-opacity=".36" stroke-width="1.5"/>
    <circle cx="120" cy="120" r="74" fill="#071624" stroke="url(#${id}-sun)" stroke-width="1.4"/>
    <circle class="login-satellites" cx="120" cy="120" r="70.5" pathLength="100"
      stroke-linecap="round" stroke="#ffe3a2" stroke-width="2" stroke-dasharray="14 2 1 8"/>
    <circle cx="120" cy="120" r="65.5" stroke="url(#${id}-sun)" stroke-width="2.6"/>
    <g class="login-comet">
      <path d="M38 120a82 82 0 0 1 164 0" stroke="url(#${id}-trace)" stroke-linecap="round" stroke-width="4.3"/>
      <path d="M38 120a82 82 0 0 0 82 82" stroke="var(--beam)" stroke-width="1.5" opacity=".52"/>
      <circle cx="38" cy="120" r="5.1" fill="#ffe5aa"/>
      <circle cx="202" cy="120" r="6.8" fill="#fffedc"/>
      <g transform="translate(202 120) scale(1.44)">${spark}</g>
    </g>
  </svg>`;
}
