// js/icons.js — small inline SVG helpers, kept as JS strings so any page can drop them in.

export const pawIcon = `<svg viewBox="0 0 24 24" fill="currentColor"><path d="M8.5 9.3c1 0 1.9-1.1 1.9-2.5S9.5 4.3 8.5 4.3s-1.9 1.1-1.9 2.5 .9 2.5 1.9 2.5zm7 0c1 0 1.9-1.1 1.9-2.5s-.9-2.5-1.9-2.5-1.9 1.1-1.9 2.5 .9 2.5 1.9 2.5zM4.8 13.2c.9 0 1.6-.9 1.6-2.1s-.7-2.1-1.6-2.1-1.6.9-1.6 2.1.7 2.1 1.6 2.1zm14.4 0c.9 0 1.6-.9 1.6-2.1s-.7-2.1-1.6-2.1-1.6.9-1.6 2.1.7 2.1 1.6 2.1zM12 12.6c-2.4 0-5.2 1.8-5.2 4.3 0 1.4 1.1 2.3 2.4 2.3.9 0 1.6-.4 2.8-.4s1.9.4 2.8.4c1.3 0 2.4-.9 2.4-2.3 0-2.5-2.8-4.3-5.2-4.3z"/></svg>`;

export const vanIcon = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M3 16V8a1 1 0 0 1 1-1h9l4 4h2a1 1 0 0 1 1 1v4h-2M3 16h2m0 0a2 2 0 1 0 4 0m-4 0h9m0 0a2 2 0 1 0 4 0m-4 0h2" stroke-linecap="round" stroke-linejoin="round"/><path d="M13 7v4h6" stroke-linecap="round" stroke-linejoin="round"/></svg>`;

export const iconCheck = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M20 7 10 17l-5-5" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
export const iconClock = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 3" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
export const iconShield = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M12 3l7 3v6c0 4.5-3 7.5-7 9-4-1.5-7-4.5-7-9V6l7-3z" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
export const iconChat = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M21 11.5a8.5 8.5 0 0 1-12.6 7.4L3 20l1.2-5.2A8.5 8.5 0 1 1 21 11.5z" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
export const iconMap = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M9 20l-6-3V4l6 3 6-3 6 3v13l-6-3-6 3z" stroke-linecap="round" stroke-linejoin="round"/><path d="M9 7v13M15 4v13" stroke-linecap="round"/></svg>`;
export const iconCarrier = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><rect x="3" y="8" width="18" height="12" rx="2"/><path d="M8 8V6a4 4 0 0 1 8 0v2" stroke-linecap="round"/><circle cx="12" cy="14" r="2"/></svg>`;

export function pawTrail() {
  return `<div class="paw-trail" aria-hidden="true">${pawIcon}<span class="line"></span>${pawIcon}</div>`;
}

export function dividerPaws(n = 5) {
  return `<div class="divider-paws" aria-hidden="true">${Array(n).fill(pawIcon).join("")}</div>`;
}
