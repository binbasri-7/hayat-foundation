let dirty = false;
const subs = new Set<() => void>();

export const isDirty = () => dirty;
export function markDirty() {
  if (!dirty) {
    dirty = true;
    subs.forEach((f) => f());
  }
}
export function clearDirty() {
  if (dirty) {
    dirty = false;
    subs.forEach((f) => f());
  }
}
export const onDirtyChange = (f: () => void) => (subs.add(f), () => subs.delete(f));
