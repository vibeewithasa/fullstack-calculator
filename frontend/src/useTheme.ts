import { useLayoutEffect, useState, useSyncExternalStore } from 'react'

export type Theme = 'light' | 'dark'

export const THEME_KEY = 'calculator-theme'

// The page background, for the browser's own bar. Matches --page and index.html.
const PAGE_COLOR: Record<Theme, string> = { light: '#f2f1ec', dark: '#101412' }

const darkQuery = () => window.matchMedia?.('(prefers-color-scheme: dark)')

function subscribe(onChange: () => void) {
  const query = darkQuery()
  query?.addEventListener('change', onChange)
  return () => query?.removeEventListener('change', onChange)
}

// Storage can be blocked or full; the theme then lasts for this visit only.
function storedTheme(): Theme | null {
  try {
    const value = localStorage.getItem(THEME_KEY)
    return value === 'light' || value === 'dark' ? value : null
  } catch {
    return null
  }
}

/** The operating system's theme, until the user picks one. */
export function useTheme() {
  const [chosen, setChosen] = useState(storedTheme)
  const systemDark = useSyncExternalStore(subscribe, () => darkQuery()?.matches ?? false)
  const theme: Theme = chosen ?? (systemDark ? 'dark' : 'light')

  // index.html applies a stored choice before first paint; this keeps it in step.
  useLayoutEffect(() => {
    // Without a choice, the stylesheet follows the system by itself.
    if (chosen) document.documentElement.dataset.theme = chosen
    else delete document.documentElement.dataset.theme
    // Each tag keeps its media query, so without a choice both follow the system.
    for (const meta of document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')) {
      const system = meta.getAttribute('media')?.includes('dark') ? 'dark' : 'light'
      meta.content = PAGE_COLOR[chosen ?? system]
    }
  }, [chosen])

  function toggle() {
    const next: Theme = theme === 'dark' ? 'light' : 'dark'
    setChosen(next)
    try {
      localStorage.setItem(THEME_KEY, next)
    } catch {
      // Nothing to do: the choice still applies to this visit.
    }
  }

  return { theme, toggle }
}
