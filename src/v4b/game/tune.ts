import type { ArtId, ModId } from '../core/ids.js';
import type { Run, RunCommand } from '../core/run.js';
import { isPassiveArt, PASSIVE_FORBIDDEN_MODS, PASSIVE_MAX_EQUIPPED } from '../core/content.js';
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

  /** Mirrors Run.canEquipArt / canEquipMod on the draft, so a confirmed draft never diverges from the run. */
  refusal(slotIdx: SlotIndex): 'passiveModForbidden' | 'passiveLimit' | null {
    const item = this.selectedBag;
    const slot = this.slots[slotIdx];
    if (!item) return null;
    if (item.kind === 'mod') return isPassiveArt(slot.art) && PASSIVE_FORBIDDEN_MODS.includes(item.id) ? 'passiveModForbidden' : null;
    if (!isPassiveArt(item.id)) return null;
    if (slot.mod && PASSIVE_FORBIDDEN_MODS.includes(slot.mod)) return 'passiveModForbidden';
    const others = this.slots.filter(other => other.index !== slotIdx && isPassiveArt(other.art));
    return others.length >= PASSIVE_MAX_EQUIPPED || others.some(other => other.art === item.id) ? 'passiveLimit' : null;
  }

  equip(slotIdx: SlotIndex) {
    const item = this.selectedBag;
    if (!item) return;
    const refused = this.refusal(slotIdx);
    if (refused) return refused;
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
      slot.chargeMilli = isPassiveArt(slot.art) ? 0 : Math.min(slot.chargeMilli, slotCap(slot));
    }
    this.edits.push({ op: 'equip', kind: item.kind, index: item.index, slotIdx });
    this.selectedBag = null;
    this.selected = null;
  }
}
