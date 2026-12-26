/** Modül Oluşturucu'nun plan iş parçacığı: gelen istekleri sırayla hesaplar (builder_planner.ts). */
import { parentPort } from 'node:worker_threads'
import { FieldSpecError, PlanError } from '@atlas/cli'
import { planFiles, previewFiles } from './builder_plan.ts'
import type { PlannerReply, PlannerRequest } from './builder_planner.ts'

const reply = (message: PlannerReply) => parentPort!.postMessage(message)

parentPort!.on('message', ({ id, action, request }: PlannerRequest) => {
  try {
    reply({ id, result: action === 'preview' ? previewFiles(request) : planFiles(request) })
  } catch (error) {
    // Hata sınıfı iş parçacığı sınırında kaybolur; kullanıcının düzelteceği hata ayrıca işaretlenir.
    const { message, stack } = error as Error
    reply({ id, error: { message, input: error instanceof PlanError || error instanceof FieldSpecError, ...(stack ? { stack } : {}) } })
  }
})
