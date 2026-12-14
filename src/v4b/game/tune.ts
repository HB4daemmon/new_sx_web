import type { ArtId, ModId } from '../core/ids.js';
import { canUnequipSlot, equipSlot, unequipSlot, type Run, type RunCommand } from '../core/run.js';
import { isPassiveArt, PASSIVE_MAX_EQUIPPED } from '../core/content.js';
import type { SlotIndex } from '../core/slots.js';

type Edit = Extract<RunCommand, { op: 'swap_slots' | 'equip' | 'unequip' }>;
export type BagItem = { kind: 'art'; id: ArtId; index: number } | { kind: 'mod'; id: ModId; index: number };

/** A draft of the tune screen. Its commands reach the normal Run entry point only on confirmation. */
export class TuneDraft {
  readonly slots;
  private readonly equipment;
  readonly edits: Edit[] = [];
  selected: SlotIndex | null = null;
  selectedBag: BagItem | null = null;

  constructor(run: Run) {
    const state = run.state;
    this.slots = state.slots.map(slot => ({ ...slot }));
    this.equipment = {
      slots: this.slots, bagArtifacts: [...state.bagArtifacts], honedBag: [...state.honedBag],
      bagMods: [...state.bagMods], artTiers: { ...state.artTiers },
    };
  }

  get bag(): BagItem[] {
    return [
      ...this.equipment.bagArtifacts.map((id, index) => ({ kind: 'art' as const, id, index })),
      ...this.equipment.bagMods.map((id, index) => ({ kind: 'mod' as const, id, index })),
    ];
  }

  swap(left: SlotIndex, right: SlotIndex) {
    const a = this.slots[left], b = this.slots[right];
    this.slots[left] = { ...b, index: left };
    this.slots[right] = { ...a, index: right };
    this.edits.push({ op: 'swap_slots', left, right });
    this.selected = null;
  }

  refusal(slotIdx: SlotIndex): 'passiveLimit' | null {
    const item = this.selectedBag;
    if (!item || item.kind === 'mod' || !isPassiveArt(item.id)) return null;
    const others = this.slots.filter(other => other.index !== slotIdx && isPassiveArt(other.art));
    return others.length >= PASSIVE_MAX_EQUIPPED || others.some(other => other.art === item.id) ? 'passiveLimit' : null;
  }

  canUnequip(kind: 'art' | 'mod', slotIdx: SlotIndex) {
    return canUnequipSlot(this.equipment, kind, slotIdx);
  }

  unequip(kind: 'art' | 'mod', slotIdx: SlotIndex) {
    if (!unequipSlot(this.equipment, kind, slotIdx)) return false;
    this.edits.push({ op: 'unequip', kind, slotIdx });
    this.selectedBag = null;
    this.selected = null;
    return true;
  }

  equip(slotIdx: SlotIndex) {
    const item = this.selectedBag;
    if (!item) return;
    const refused = this.refusal(slotIdx);
    if (refused) return refused;
    if (!equipSlot(this.equipment, item.kind, item.index, slotIdx)) return;
    this.edits.push({ op: 'equip', kind: item.kind, index: item.index, slotIdx });
    this.selectedBag = null;
    this.selected = null;
  }
}
