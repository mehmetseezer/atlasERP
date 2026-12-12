/**
 * Primavera P6 / MS Project Grade WBS & Critical Path Method (CPM) Scheduling Engine
 * Pure domain module: Cycle Detection (DFS), Topological Sort, Forward/Backward Pass,
 * Total Float/Slack, Critical Path identification, and Hierarchical WBS Rollups.
 */

export interface CpmTaskInput {
  id: number
  parentTaskId: number | null
  wbsCode: string
  title: string
  roleName: string
  assigneeName: string
  durationDays: number
  estimatedHours: number
  spentHours: number
  unitCost: number
  progress: number
  stage: string
  isMilestone: boolean
  startDate: string | null
  deadline: string | null
}

export interface CpmDependencyEdge {
  id?: number
  predecessorId: number
  successorId: number
  type: 'FS' | 'SS' | 'FF' | 'SF'
  lagDays: number
}

export interface CpmScheduledTask extends CpmTaskInput {
  earlyStart: number
  earlyFinish: number
  lateStart: number
  lateFinish: number
  totalFloat: number
  isCritical: boolean
  depth: number
  isSummary: boolean
  rolledUpHours: number
  rolledUpSpentHours: number
  rolledUpProgress: number
  predecessorIds: number[]
  successorIds: number[]
}

export interface CpmScheduleResult {
  tasks: CpmScheduledTask[]
  criticalPathIds: number[]
  projectDurationDays: number
  hasCircularDependency: boolean
}

export class WbsCpmEngine {
  /**
   * Detects if adding or evaluating a set of directed dependency edges creates a cycle.
   */
  static hasCycle(edges: Array<{ predecessorId: number; successorId: number }>): boolean {
    const adj = new Map<number, number[]>()
    const nodes = new Set<number>()

    for (const e of edges) {
      if (e.predecessorId === e.successorId) return true
      nodes.add(e.predecessorId)
      nodes.add(e.successorId)
      const list = adj.get(e.predecessorId) || []
      list.push(e.successorId)
      adj.set(e.predecessorId, list)
    }

    const state = new Map<number, 0 | 1 | 2>() // 0=unvisited, 1=visiting, 2=visited

    const dfs = (u: number): boolean => {
      state.set(u, 1)
      for (const v of adj.get(u) || []) {
        const s = state.get(v) || 0
        if (s === 1) return true
        if (s === 0 && dfs(v)) return true
      }
      state.set(u, 2)
      return false
    }

    for (const node of nodes) {
      if ((state.get(node) || 0) === 0 && dfs(node)) {
        return true
      }
    }
    return false
  }

  /**
   * Executes Forward Pass & Backward Pass Critical Path Method (CPM)
   * and computes WBS hierarchy rollups.
   */
  static computeSchedule(
    inputs: CpmTaskInput[],
    dependencies: CpmDependencyEdge[]
  ): CpmScheduleResult {
    if (inputs.length === 0) {
      return {
        tasks: [],
        criticalPathIds: [],
        projectDurationDays: 0,
        hasCircularDependency: false,
      }
    }

    const taskMap = new Map<number, CpmTaskInput>()
    for (const t of inputs) taskMap.set(t.id, t)

    // Filter edges to tasks present in this schedule
    const validEdges = dependencies.filter(
      (e) => taskMap.has(e.predecessorId) && taskMap.has(e.successorId)
    )

    const circular = this.hasCycle(validEdges)
    const safeEdges = circular ? [] : validEdges

    const preds = new Map<number, CpmDependencyEdge[]>()
    const succs = new Map<number, CpmDependencyEdge[]>()
    const inDegree = new Map<number, number>()

    for (const t of inputs) {
      preds.set(t.id, [])
      succs.set(t.id, [])
      inDegree.set(t.id, 0)
    }

    for (const e of safeEdges) {
      preds.get(e.successorId)!.push(e)
      succs.get(e.predecessorId)!.push(e)
      inDegree.set(e.successorId, (inDegree.get(e.successorId) || 0) + 1)
    }

    // Kahn's Topological Sort
    const queue: number[] = []
    for (const t of inputs) {
      if ((inDegree.get(t.id) || 0) === 0) queue.push(t.id)
    }

    const topoOrder: number[] = []
    while (queue.length > 0) {
      const u = queue.shift()!
      topoOrder.push(u)
      for (const e of succs.get(u) || []) {
        const nextDeg = (inDegree.get(e.successorId) || 1) - 1
        inDegree.set(e.successorId, nextDeg)
        if (nextDeg === 0) queue.push(e.successorId)
      }
    }

    // Ensure any disconnected tasks are included
    for (const t of inputs) {
      if (!topoOrder.includes(t.id)) topoOrder.push(t.id)
    }

    const es = new Map<number, number>()
    const ef = new Map<number, number>()

    // Forward Pass
    for (const id of topoOrder) {
      const task = taskMap.get(id)!
      const dur = task.isMilestone ? 0 : Math.max(1, Math.round(Number(task.durationDays) || 1))
      let earlyStart = 0

      for (const edge of preds.get(id) || []) {
        const pEs = es.get(edge.predecessorId) ?? 0
        const pEf = ef.get(edge.predecessorId) ?? 0
        const lag = Number(edge.lagDays) || 0

        if (edge.type === 'FS') {
          earlyStart = Math.max(earlyStart, pEf + lag)
        } else if (edge.type === 'SS') {
          earlyStart = Math.max(earlyStart, pEs + lag)
        } else if (edge.type === 'FF') {
          earlyStart = Math.max(earlyStart, pEf + lag - dur)
        } else if (edge.type === 'SF') {
          earlyStart = Math.max(earlyStart, pEs + lag - dur)
        }
      }

      es.set(id, Math.max(0, earlyStart))
      ef.set(id, Math.max(0, earlyStart) + dur)
    }

    const projectDurationDays = Math.max(1, ...Array.from(ef.values(), (v) => v || 0))

    // Backward Pass
    const ls = new Map<number, number>()
    const lf = new Map<number, number>()

    for (let i = topoOrder.length - 1; i >= 0; i--) {
      const id = topoOrder[i]
      const task = taskMap.get(id)!
      const dur = task.isMilestone ? 0 : Math.max(1, Math.round(Number(task.durationDays) || 1))
      let lateFinish = projectDurationDays

      for (const edge of succs.get(id) || []) {
        const sLs = ls.get(edge.successorId) ?? projectDurationDays
        const sLf = lf.get(edge.successorId) ?? projectDurationDays
        const lag = Number(edge.lagDays) || 0

        if (edge.type === 'FS') {
          lateFinish = Math.min(lateFinish, sLs - lag)
        } else if (edge.type === 'SS') {
          lateFinish = Math.min(lateFinish, sLs - lag + dur)
        } else if (edge.type === 'FF') {
          lateFinish = Math.min(lateFinish, sLf - lag)
        } else if (edge.type === 'SF') {
          lateFinish = Math.min(lateFinish, sLf - lag + dur)
        }
      }

      const safeLf = Math.max(0, lateFinish)
      lf.set(id, safeLf)
      ls.set(id, Math.max(0, safeLf - dur))
    }

    // WBS Parent-Child hierarchy rollup
    const childrenByParent = new Map<number, number[]>()
    for (const t of inputs) {
      if (t.parentTaskId && taskMap.has(t.parentTaskId)) {
        const arr = childrenByParent.get(t.parentTaskId) || []
        arr.push(t.id)
        childrenByParent.set(t.parentTaskId, arr)
      }
    }

    const getDepth = (id: number, visited = new Set<number>()): number => {
      const t = taskMap.get(id)
      if (!t || !t.parentTaskId || !taskMap.has(t.parentTaskId) || visited.has(id)) return 0
      visited.add(id)
      return 1 + getDepth(t.parentTaskId, visited)
    }

    const rollup = (id: number): { hours: number; spent: number; progress: number } => {
      const kids = childrenByParent.get(id) || []
      const t = taskMap.get(id)!
      if (kids.length === 0) {
        return {
          hours: Number(t.estimatedHours || 0),
          spent: Number(t.spentHours || 0),
          progress: Number(t.progress || 0),
        }
      }
      let totalHours = 0
      let totalSpent = 0
      let weightedProg = 0
      for (const kidId of kids) {
        const r = rollup(kidId)
        const weight = r.hours > 0 ? r.hours : 1
        totalHours += r.hours
        totalSpent += r.spent
        weightedProg += r.progress * weight
      }
      const totalWeight = kids.reduce((s, kidId) => {
        const r = rollup(kidId)
        return s + (r.hours > 0 ? r.hours : 1)
      }, 0)
      return {
        hours: Number(totalHours.toFixed(1)),
        spent: Number(totalSpent.toFixed(1)),
        progress: totalWeight > 0 ? Math.round(weightedProg / totalWeight) : 0,
      }
    }

    const criticalPathIds: number[] = []
    const scheduledTasks: CpmScheduledTask[] = inputs.map((t) => {
      const earlyStart = es.get(t.id) ?? 0
      const earlyFinish = ef.get(t.id) ?? 1
      const lateStart = ls.get(t.id) ?? 0
      const lateFinish = lf.get(t.id) ?? 1
      const totalFloat = Math.max(0, lateStart - earlyStart)
      const isCritical = totalFloat === 0
      if (isCritical) criticalPathIds.push(t.id)

      const rolled = rollup(t.id)
      return {
        ...t,
        earlyStart,
        earlyFinish,
        lateStart,
        lateFinish,
        totalFloat,
        isCritical,
        depth: getDepth(t.id),
        isSummary: (childrenByParent.get(t.id) || []).length > 0,
        rolledUpHours: rolled.hours,
        rolledUpSpentHours: rolled.spent,
        rolledUpProgress: rolled.progress,
        predecessorIds: (preds.get(t.id) || []).map((e) => e.predecessorId),
        successorIds: (succs.get(t.id) || []).map((e) => e.successorId),
      }
    })

    return {
      tasks: scheduledTasks,
      criticalPathIds,
      projectDurationDays,
      hasCircularDependency: circular,
    }
  }
}
