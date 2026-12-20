import { DEFAULT_AI_CHARACTER_ID, resolveAiCharacter } from '../constants/aiCharacters';

const STORAGE_KEY_AI_CHARACTER = 'masterfx_ai_character_id';

type CharacterListener = (characterId: string) => void;

class AiPersonaService {
  private characterId: string = DEFAULT_AI_CHARACTER_ID;
  private listeners = new Set<CharacterListener>();

  constructor() {
    this.characterId = this.loadSavedCharacterId();
  }

  private loadSavedCharacterId(): string {
    if (typeof window === 'undefined') return DEFAULT_AI_CHARACTER_ID;
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY_AI_CHARACTER);
      if (raw) {
        return resolveAiCharacter(raw).id;
      }
    } catch {
      // ignore storage errors
    }
    return DEFAULT_AI_CHARACTER_ID;
  }

  public getCharacterId(): string {
    return this.characterId;
  }

  public setCharacterId(nextId: string): void {
    const resolved = resolveAiCharacter(nextId).id;
    this.characterId = resolved;
    if (typeof window !== 'undefined') {
      try {
        window.localStorage.setItem(STORAGE_KEY_AI_CHARACTER, resolved);
      } catch {
        // ignore storage errors
      }
    }
    this.listeners.forEach((cb) => {
      try {
        cb(resolved);
      } catch {
        // ignore
      }
    });
  }

  public subscribe(listener: CharacterListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }
}

export const aiPersonaService = new AiPersonaService();
