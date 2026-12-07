import { labelsFor, type ConversationMode } from '@workspace/shared';
import type { LangCode } from './checked-turn';
import type { Side } from './orientation-policy';

export type SoloUiLabels = {
  soloMode: string;
  splitMode: string;
  partnerTurn: string;
  speechUnavailable: string;
  play: string;
  stop: string;
};

export function toggleConversationMode(
  mode: ConversationMode,
): ConversationMode {
  return mode === 'split' ? 'solo' : 'split';
}

/**
 * In one-person read-aloud mode, saving the owner's (bottom) approved turn
 * automatically plays the translation aloud in the partner's language.
 */
export function shouldAutoPlayAfterSave(
  mode: ConversationMode,
  senderSide: Side,
): boolean {
  return mode === 'solo' && senderSide === 'bottom';
}

/**
 * In one-person mode, partner turns (top) translate and save directly without
 * requiring a back-translation approval step.
 */
export function isDirectPartnerTurn(
  mode: ConversationMode,
  senderSide: Side,
): boolean {
  return mode === 'solo' && senderSide === 'top';
}

export function resolveSoloUiLabels(ownerLang: LangCode): SoloUiLabels {
  const L = labelsFor(ownerLang);
  return {
    soloMode: L.soloMode,
    splitMode: L.splitMode,
    partnerTurn: L.partnerTurn,
    speechUnavailable: L.speechUnavailable,
    play: L.play,
    stop: L.stop,
  };
}
