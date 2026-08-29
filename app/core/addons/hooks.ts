/**
 * Addon Event Bus
 *
 * Lightweight pub/sub system for inter-addon communication.
 * Addons can emit and listen to events during their lifecycle.
 *
 * Built-in events:
 *   - `addon:registered`  — fired after an addon's register() hook
 *   - `addon:booted`      — fired after an addon's boot() hook
 *   - `addon:ready`       — fired after an addon's ready() hook
 *   - `addon:shutdown`    — fired before an addon's shutdown() hook
 */

type EventHandler = (...args: unknown[]) => void | Promise<void>

export class EventBus {
  private readonly listeners = new Map<string, EventHandler[]>()

  /** Subscribe to an event. Returns an unsubscribe function. */
  on(event: string, handler: EventHandler): () => void {
    if (!this.listeners.has(event)) {
      this.listeners.set(event, [])
    }

    this.listeners.get(event)!.push(handler)

    return () => {
      const handlers = this.listeners.get(event)
      if (handlers) {
        const index = handlers.indexOf(handler)
        if (index !== -1) handlers.splice(index, 1)
      }
    }
  }

  /** Subscribe to an event, but only fire once. */
  once(event: string, handler: EventHandler): () => void {
    const unsubscribe = this.on(event, (...args) => {
      unsubscribe()
      return handler(...args)
    })
    return unsubscribe
  }

  /** Emit an event, calling all registered handlers sequentially. */
  async emit(event: string, ...args: unknown[]): Promise<void> {
    const handlers = this.listeners.get(event) ?? []
    for (const handler of handlers) {
      await handler(...args)
    }
  }

  /** Remove all listeners for a specific event, or all events. */
  clear(event?: string): void {
    if (event) {
      this.listeners.delete(event)
    } else {
      this.listeners.clear()
    }
  }
}
