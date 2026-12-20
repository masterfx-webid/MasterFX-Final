import {
  DEFAULT_AI_CHARACTER_ID,
  resolveAiCharacter,
  resolveCharacterForVoice,
} from '../constants/aiCharacters';
import { speechService } from './speechService';

const STORAGE_KEY_AI_CHARACTER = 'masterfx_ai_character_id';

type CharacterListener = (characterId: string) => void;

/**
 * Unified Character & Voice Persona Service.
 * The active anime character is ALWAYS derived from and synced with the active
 * TTS voice so character appearance, lip-sync, eye gaze, and body movement
 * match the selected voice as one single persona.
 */
class AiPersonaService {
  private characterId: string = DEFAULT_AI_CHARACTER_ID;
  private listeners = new Set<CharacterListener>();

  constructor() {
    this.characterId = this.resolveInitialCharacterId();
    // Keep character automatically synced whenever voice changes anywhere in the app
    speechService.onVoiceChange((nextVoiceId) => {
      const matchedChar = resolveCharacterForVoice(nextVoiceId).id;
      this.applyCharacter(matchedChar);
    });
  }

  private resolveInitialCharacterId(): string {
    const voiceId = speechService.getVoiceId();
    const matched = resolveCharacterForVoice(voiceId).id;
    this.persistCharacterId(matched);
    return matched;
  }

  private persistCharacterId(id: string): void {
    if (typeof window === 'undefined') return;
    try {
      window.localStorage.setItem(STORAGE_KEY_AI_CHARACTER, id);
    } catch {
      // ignore storage errors
    }
  }

  private applyCharacter(resolvedId: string): void {
    if (this.characterId === resolvedId) return;
    this.characterId = resolvedId;
    this.persistCharacterId(resolvedId);
    this.listeners.forEach((cb) => {
      try {
        cb(resolvedId);
      } catch {
        // ignore
      }
    });
  }

  public getCharacterId(): string {
    return resolveCharacterForVoice(speechService.getVoiceId()).id;
  }

  /**
   * Switches character by switching to its unified recommended voice so
   * character & voice can never drift out of sync.
   */
  public setCharacterId(nextId: string): void {
    const resolved = resolveAiCharacter(nextId);
    speechService.setVoiceId(resolved.recommendedVoiceId);
    this.applyCharacter(resolved.id);
  }

  public subscribe(listener: CharacterListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }
}

export const aiPersonaService = new AiPersonaService();
