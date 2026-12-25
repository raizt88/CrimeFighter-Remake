# Lokales Ollama-Setup für Crime Fighter Remake

Übersicht der lokalen LLMs (optimiert für **RTX 5080 Laptop, 16 GB VRAM / 31,1 GB RAM**) für die Weiterentwicklung des *Crime Fighter*-Remakes (TypeScript, PixiJS v8, React/Tailwind & Game Design).

> **Status (2026-12-26):** Komplett eingerichtet und live auf **Ollama `0.40.25`** mit `OLLAMA_FLASH_ATTENTION=1` + `OLLAMA_KV_CACHE_TYPE=q8_0` getestet. Original-Version gesichert in `C:\Tools\.backup\CrimeFighter_2026-12-26\`.

---

## 1. Installierte Modelle & Arbeitsteilung

| Aufgabe im Projekt | Ollama-Tag | Status / Disk | Gemessen (64K / `q8_0`) | Stärke für dein Spiel |
| :--- | :--- | :--- | :--- | :--- |
| **Agentic Coding (Favorit)** | `mimo-v2.6:9b` | Installiert (6,6 GB) | **6,9 GB VRAM**, `100% GPU`, **99,0 tok/s**, Tool-Call OK | Xiaomi-Fine-Tune auf Qwen3.5-9B-Basis (Thinking, Tools, Vision, MIT). Einfacher Tool-Call-Test auf `0.40.25` fehlerfrei — bei sehr langen Multi-Round-Loops trotzdem beobachten. |
| **Agentic Coding (Fallback)** | `qwen3.5:9b` | Installiert (6,6 GB) | **6,9 GB VRAM**, `100% GPU`, **78,5 tok/s**, Tool-Call OK | Sehr zuverlässiges Tool-Calling — direkter Fallback, falls `mimo-v2.6:9b` in langen Agent-Loops hängen sollte. |
| **Game Design, Humor & Coup-JSONs** | `gemma4:12b` | Installiert (8,0 GB) | *(Bestandsmodell)* | Sprachlich flüssiger und kreativer für 90er-Noir-Schlagzeilen, Crew-Marotten und Coup-Entwürfe (Ausgabe immer durch `src/data/opportunity.schema.ts` prüfen). |
| **Schnelles Autocomplete (FIM)** | `qwen2.5-coder:1.5b-base` | Installiert (986 MB) | **1,1 GB VRAM** (bei `num_ctx: 4096`), `100% GPU`, **335,4 tok/s** | **`-base`-Variante** mit nativem `insert` (kein `:1.5b` Instruct, das Chat/Markdown einstreut!). Läuft **parallel** zu `mimo-v2.6:9b` (zusammen **8,0 GB / 16 GB VRAM**). |
| **Schwergewicht (bereits vorhanden)** | `qwen3.8:27b` | Installiert (17 GB) | *(nicht mit 64K-Parallelbetrieb)* | Ersetzt vorerst `qwen3-coder:30b` (19 GB), da `31,1 GB` RAM knapp für ein zweites Schwergewicht sind. `gemma4:26b` (18 GB) ist ebenfalls lokal vorhanden. |

*(Bestandsmodelle `gemma4:12b`, `gemma4:26b`, `qwen3.5:4b/9b`, `qwen3.8:27b`, `glm-ocr`, `embeddinggemma-2` unverändert lassen — sie werden u. a. von `sort_documents.py` und `local_prep.py` genutzt.)*

---

## 2. Aktive Ollama-Umgebungsvariablen (Windows User-Env)

```text
OLLAMA_NO_CLOUD=1
OLLAMA_CONTEXT_LENGTH=65536
OLLAMA_FLASH_ATTENTION=1
OLLAMA_KV_CACHE_TYPE=q8_0
```

* **`OLLAMA_FLASH_ATTENTION=1` + `OLLAMA_KV_CACHE_TYPE=q8_0`** halbiert den KV-Cache-VRAM bei 64K-Kontext, sodass `mimo-v2.6:9b` (64K) und `qwen2.5-coder:1.5b-base` (4K) gleichzeitig bei `100% GPU` bleiben.
* **Wichtig im IDE-Client:** Für `qwen2.5-coder:1.5b-base` (FIM) explizit **`num_ctx: 4096`** (max. `8192`) setzen, damit das globale 64K-Fenster seinen Cache nicht unnötig aufbläht.
* **Hinweis nach Env-Änderung:** Falls Ollama nach dem Anpassen noch nicht neu gestartet wurde, Ollama einmal über das Startmenü starten.

---

## 3. Verifizierte Praxis-Regeln

1. **Mit `ollama ps` gegenbremsen:**
   Nach dem Start prüfen, ob `PROCESSOR` auf **`100% GPU`** und `CONTEXT` auf `65536` (bzw. `4096` beim FIM-Modell) steht.
2. **Klare Trennung von Design und Code:**
   * **`gemma4:12b`** entwirft Coups/Texte/JSONs → Validierung automatisch per `npm run check` gegen Zod (`src/data/opportunity.schema.ts`).
   * **`mimo-v2.6:9b`** (oder **`qwen3.5:9b`**) setzt TypeScript, Tests und PixiJS-v8-Module um → Regeln in `AGENTS.md` + `.agents/skills/pixijs/`.
3. **Pflicht-Gate vor „fertig“:** `npm run check` (`tsc --noEmit && eslint . && vitest run`) und bei größeren Umbauten der frische Review über `.agents/skills/goldfisch-review/SKILL.md`.
