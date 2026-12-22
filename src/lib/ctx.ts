import { createContext, useContext } from 'react'
import type { Row } from './workbench'
export interface AppCtx {
  projects: Row[]; project: Row | null; setProjectId: (id: string) => void; reloadProjects: () => Promise<void>
  roc: boolean; setRoc: (v: boolean) => void; role: string; go: (page: string, day?: string) => void; focusDay: string | null
}
export const Ctx = createContext<AppCtx>(null as never)
export const useApp = () => useContext(Ctx)
