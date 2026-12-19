/**
 * Generic object pool to prevent per-frame heap allocations for entities, projectiles, and effects.
 */
export class ObjectPool<T> {
  private readonly free: T[] = [];
  private readonly activeSet = new Set<T>();
  private readonly factory: () => T;
  private readonly resetFn: (item: T) => void;

  constructor(factory: () => T, resetFn: (item: T) => void, preallocate = 0) {
    this.factory = factory;
    this.resetFn = resetFn;
    for (let i = 0; i < preallocate; i++) {
      this.free.push(this.factory());
    }
  }

  acquire(): T {
    const item = this.free.pop() ?? this.factory();
    this.resetFn(item);
    this.activeSet.add(item);
    return item;
  }

  release(item: T): void {
    if (!this.activeSet.delete(item)) return;
    this.resetFn(item);
    this.free.push(item);
  }

  releaseAll(): void {
    for (const item of this.activeSet) {
      this.resetFn(item);
      this.free.push(item);
    }
    this.activeSet.clear();
  }

  get active(): ReadonlySet<T> {
    return this.activeSet;
  }

  get activeCount(): number {
    return this.activeSet.size;
  }

  get freeCount(): number {
    return this.free.length;
  }
}
