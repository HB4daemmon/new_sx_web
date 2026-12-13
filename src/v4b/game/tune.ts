import type { ArtId, ModId } from '../core/ids.js';
import type { Run, RunCommand } from '../core/run.js';
import { slotCap, type SlotIndex } from '../core/slots.js';

type Edit = Extract<RunCommand, { op: 'swap_slots' | 'equip' }>;
export type BagItem = { kind: 'art'; id: ArtId; index: number } | { kind: 'mod'; id: ModId; index: number };

/** A draft of the tune screen. Its commands reach the normal Run entry point only on confirmation. */
export class TuneDraft {
  readonly slots;
  private readonly arts;
  private readonly mods;
  private readonly honed;
  readonly edits: Edit[] = [];
  selected: SlotIndex | null = null;
  selectedBag: BagItem | null = null;

  constructor(run: Run) {
    const state = run.state;
    this.slots = state.slots.map(slot => ({ ...slot }));
    this.arts = [...state.bagArtifacts];
    this.honed = new Set(state.honedBag);
    this.mods = [...state.bagMods];
  }

  get bag(): BagItem[] {
    return [
      ...this.arts.map((id, index) => ({ kind: 'art' as const, id, index })),
      ...this.mods.map((id, index) => ({ kind: 'mod' as const, id, index })),
    ];
  }

  swap(left: SlotIndex, right: SlotIndex) {
    const a = this.slots[left], b = this.slots[right];
    this.slots[left] = { ...b, index: left };
    this.slots[right] = { ...a, index: right };
    this.edits.push({ op: 'swap_slots', left, right });
    this.selected = null;
  }

  equip(slotIdx: SlotIndex) {
    const item = this.selectedBag;
    if (!item) return;
    const slot = this.slots[slotIdx];
    if (item.kind === 'art') {
      this.arts.splice(item.index, 1);
      if (slot.art) this.arts.push(slot.art);
      if (slot.art && slot.honed) this.honed.add(slot.art);
      slot.honed = this.honed.delete(item.id);
      slot.art = item.id;
      slot.chargeMilli = 0;
    } else {
      this.mods.splice(item.index, 1);
      if (slot.mod) this.mods.push(slot.mod);
      slot.mod = item.id;
      slot.chargeMilli = Math.min(slot.chargeMilli, slotCap(slot));
    }
    this.edits.push({ op: 'equip', kind: item.kind, index: item.index, slotIdx });
    this.selectedBag = null;
    this.selected = null;
  }
}
