import { app, dialog, DialogDimension } from '@microsoft/teams-js'

import {
  isTeamsMobileAgent,
  isTeamsMockAllowed,
  normalizeTeamsContext,
  normalizeTheme,
  simulatedTeamsContext,
} from './teamsContext'
import type {
  TeamsContext,
  TeamsHost,
  TeamsTheme,
} from './teamsTypes'

class MicrosoftTeamsHost implements TeamsHost {
  readonly kind = 'teams' as const

  async initialize(): Promise<TeamsContext> {
    await app.initialize()
    const context = normalizeTeamsContext(await app.getContext())
    app.notifyAppLoaded()
    await app.notifySuccess()
    return context
  }

  onThemeChange(handler: (theme: TeamsTheme) => void): () => void {
    app.registerOnThemeChangeHandler((theme) => {
      handler(normalizeTheme(theme))
    })

    // TeamsJS supports one handler but does not expose an unregister method.
    // Replacing it with a no-op prevents updates after this provider unmounts.
    return () => app.registerOnThemeChangeHandler(() => undefined)
  }
}

class SimulatedTeamsHost implements TeamsHost {
  readonly kind = 'simulated' as const
  private readonly search: string

  constructor(search: string) {
    this.search = search
  }

  async initialize(): Promise<TeamsContext> {
    return simulatedTeamsContext(this.search)
  }

  onThemeChange(): () => void {
    return () => undefined
  }
}

class StandaloneHost implements TeamsHost {
  readonly kind = 'standalone' as const

  async initialize(): Promise<null> {
    return null
  }

  onThemeChange(): () => void {
    return () => undefined
  }
}

export function createTeamsHost(
  currentWindow: Window = window,
): TeamsHost {
  const query = new URLSearchParams(currentWindow.location.search)

  if (
    isTeamsMockAllowed(
      import.meta.env.VITE_TEAMS_MOCK_ENABLED === 'true',
      import.meta.env.PROD,
    ) &&
    query.get('teamsMock') === '1'
  ) {
    return new SimulatedTeamsHost(currentWindow.location.search)
  }

  if (currentWindow.self !== currentWindow.top || isTeamsMobileAgent(currentWindow.navigator.userAgent)) {
    return new MicrosoftTeamsHost()
  }

  return new StandaloneHost()
}

/**
 * Close the dialog this page is shown in, when it is one: the checkpoint
 * pop-up over a meeting. Returns false outside a Teams dialog, where there is
 * nothing to close.
 */
export function closeTeamsDialog(): boolean {
  try {
    if (!dialog.url.isSupported()) return false
    dialog.url.submit()
    return true
  } catch {
    return false
  }
}

/**
 * Open a C.L.I.P page in a large Teams dialog over the meeting. Returns false
 * outside Teams, or where Teams has no dialogs, so the caller can open it in
 * a browser tab instead.
 */
export function openInTeamsDialog(url: string, title: string): boolean {
  try {
    if (!dialog.url.isSupported()) return false
    dialog.url.open({ url, title, size: { height: DialogDimension.Large, width: DialogDimension.Large } })
    return true
  } catch {
    return false
  }
}
