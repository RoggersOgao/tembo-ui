/** Opens the page the person was on their way to (`?next=`), or the overview (/dashboard). Only ever a page of this site. */
export function goOn() {
  window.location.assign(target());
}

/** The same, for someone who should not have been on the page at all: it is not kept in the history, so Back does not return to it. */
export function goOnInstead() {
  window.location.replace(target());
}

function target(): string {
  const next = new URLSearchParams(window.location.search).get("next");
  let to = "/dashboard";
  try {
    const url = new URL(next ?? "/dashboard", window.location.origin);
    if (url.origin === window.location.origin) to = url.pathname + url.search;
  } catch {
    // Not an address: the overview
  }
  return to;
}
