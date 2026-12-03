import { createContext } from 'react'

/**
 * Inside the app frame, the back arrow sits above every page, so a page
 * without a header of its own still has a way back. Teams has no browser
 * back button, so without it some pages were dead ends there.
 *
 * A page that names its own parent (PageHeader's `back`) says so through
 * this, and the frame leaves its arrow out rather than show two. Null
 * outside the frame, where PageHeader shows the arrow itself.
 */
export const PageBackContext = createContext<((ownsBack: boolean) => void) | null>(null)
