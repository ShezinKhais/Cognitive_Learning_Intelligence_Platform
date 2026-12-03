/**
 * What the back arrow above a page's title does.
 *
 * Inside Teams there is no browser back button, so without this the only
 * way out of a page was another item in the side menu. The arrow goes back
 * through the pages this tab has visited. A page opened directly (a link
 * from a Teams notice, or the first page of the tab) has nothing behind it,
 * so a page below the side menu's own pages goes to the person's home
 * instead; a side-menu page opened that way has no arrow.
 */
export type BackAction = 'history' | 'home' | null

/** How far into this tab's history the current page is. React Router keeps
 * it as `idx` in the history state; anything else counts as the start. */
export function historyIndex(state: unknown): number {
  if (typeof state !== 'object' || state === null) return 0
  const idx = (state as { idx?: unknown }).idx
  return typeof idx === 'number' && Number.isFinite(idx) ? idx : 0
}

export function backAction(
  pathname: string,
  index: number,
  topLevel: readonly string[],
): BackAction {
  if (index > 0) return 'history'
  const path = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname
  if (path === '/' || topLevel.includes(path)) return null
  return 'home'
}
