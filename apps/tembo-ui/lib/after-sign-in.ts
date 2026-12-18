/** Opens the page the person was on their way to (`?next=`), or the overview. Only ever a page of this site. */
export function goOn() {
  const next = new URLSearchParams(window.location.search).get("next");
  let target = "/";
  try {
    const url = new URL(next ?? "/", window.location.origin);
    if (url.origin === window.location.origin) target = url.pathname + url.search;
  } catch {
    // Not an address: the overview
  }
  window.location.assign(target);
}
