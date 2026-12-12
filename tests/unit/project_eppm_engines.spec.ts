import { test } from '@japa/runner'
import { ProjectLifecycleEngine } from '../../addons/project/domain/project_lifecycle_engine.ts'
import { WbsCpmEngine, type CpmTaskInput } from '../../addons/project/domain/wbs_cpm_engine.ts'
import { ProjectAnalyticsEngine } from '../../addons/project/domain/project_analytics_engine.ts'

test.group('Enterprise Project Operations — Pure Domain Engines', () => {
  test('Lifecycle State Machine blocks unapproved jump to active and allows controlled flow', ({
    assert,
  }) => {
    assert.isFalse(ProjectLifecycleEngine.canTransition('draft', 'active'))
    assert.isFalse(ProjectLifecycleEngine.validateTransition('draft', 'active').ok)

    assert.isTrue(ProjectLifecycleEngine.canTransition('draft', 'submitted'))
    assert.isTrue(ProjectLifecycleEngine.canTransition('submitted', 'approved'))
    assert.isTrue(ProjectLifecycleEngine.canTransition('approved', 'active'))
    assert.isTrue(ProjectLifecycleEngine.canTransition('active', 'completed'))
    assert.isTrue(ProjectLifecycleEngine.canTransition('completed', 'closed'))
  })

  test('WBS CPM Engine detects circular dependencies (DFS)', ({ assert }) => {
    assert.isTrue(
      WbsCpmEngine.hasCycle([
        { predecessorId: 1, successorId: 2 },
        { predecessorId: 2, successorId: 3 },
        { predecessorId: 3, successorId: 1 },
      ])
    )
    assert.isTrue(WbsCpmEngine.hasCycle([{ predecessorId: 5, successorId: 5 }]))
    assert.isFalse(
      WbsCpmEngine.hasCycle([
        { predecessorId: 1, successorId: 2 },
        { predecessorId: 1, successorId: 3 },
        { predecessorId: 2, successorId: 4 },
        { predecessorId: 3, successorId: 4 },
      ])
    )
  })

  test('WBS CPM Engine computes Forward/Backward Pass, Total Float and Critical Path', ({
    assert,
  }) => {
    const mkTask = (
      id: number,
      durationDays: number,
      parentTaskId: number | null = null
    ): CpmTaskInput => ({
      id,
      parentTaskId,
      wbsCode: `1.${id}`,
      title: `Task ${id}`,
      roleName: 'Danışman',
      assigneeName: 'Test',
      durationDays,
      estimatedHours: durationDays * 8,
      spentHours: 0,
      unitCost: 650,
      progress: 0,
      stage: 'todo',
      isMilestone: false,
      startDate: null,
      deadline: null,
    })

    // Path A: 1 (4d) -> 2 (6d) -> 4 (3d) = 13 days (CRITICAL)
    // Path B: 1 (4d) -> 3 (2d) -> 4 (3d) = 9 days (Float = 4 days)
    const result = WbsCpmEngine.computeSchedule(
      [mkTask(1, 4), mkTask(2, 6), mkTask(3, 2), mkTask(4, 3)],
      [
        { predecessorId: 1, successorId: 2, type: 'FS', lagDays: 0 },
        { predecessorId: 1, successorId: 3, type: 'FS', lagDays: 0 },
        { predecessorId: 2, successorId: 4, type: 'FS', lagDays: 0 },
        { predecessorId: 3, successorId: 4, type: 'FS', lagDays: 0 },
      ]
    )

    assert.isFalse(result.hasCircularDependency)
    assert.equal(result.projectDurationDays, 13)
    assert.deepEqual(result.criticalPathIds, [1, 2, 4])

    const t3 = result.tasks.find((t) => t.id === 3)!
    assert.equal(t3.earlyStart, 4)
    assert.equal(t3.earlyFinish, 6)
    assert.equal(t3.totalFloat, 4)
    assert.isFalse(t3.isCritical)
  })

  test('EVM Engine computes CPI, SPI, EAC, ETC, VAC, S-Curve, Heatmap and 5x5 Risk Matrix', ({
    assert,
  }) => {
    const evm = ProjectAnalyticsEngine.computePortfolioEvm(
      [
        {
          id: 1,
          code: 'PRJ-001',
          name: 'ERP Rollout',
          status: 'in_progress',
          budget: 100000,
          startDate: '2026-01-01',
          deadline: '2026-06-30',
          progressPct: 50,
          loggedHours: 40, // 40 * 1000 = 40,000 AC vs 50,000 EV => CPI = 1.25
          estimatedHours: 80,
          openRiskCount: 1,
          billedMilestonesAmount: 25000,
        },
      ],
      1000,
      85,
      '2026-04-01'
    )

    const row = evm.rows[0]
    assert.equal(row.earnedValue, 50000)
    assert.equal(row.actualCost, 40000)
    assert.equal(row.cpi, 1.25)
    assert.equal(row.eac, 80000)
    assert.equal(row.etc, 40000)
    assert.equal(row.vac, 20000)

    const sCurve = ProjectAnalyticsEngine.computeSCurve(100000, 50000, [
      { label: 'Oca', actualCost: 10000 },
      { label: 'Şub', actualCost: 15000 },
      { label: 'Mar', actualCost: 15000 },
    ])
    assert.equal(sCurve.length, 3)
    assert.equal(sCurve[2].ac, 40000)

    const matrix = ProjectAnalyticsEngine.computeRiskMatrix([
      {
        id: 1,
        code: 'RSK-1',
        title: 'Kritik',
        probability: 5,
        impact: 5,
        score: 25,
        status: 'open',
      },
      {
        id: 2,
        code: 'RSK-2',
        title: 'Kapalı',
        probability: 5,
        impact: 5,
        score: 25,
        status: 'closed',
      },
    ])
    assert.equal(matrix.length, 5)
    assert.equal(matrix[0][4].count, 1) // prob=5, impact=5 (closed excluded)
    assert.equal(matrix[0][4].zone, 'critical')
  })
})
