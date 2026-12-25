---
name: goldfisch-review
description: Frischer Read-only-Review (ohne Chat-Verlauf) gegen typische Vibecoding-Fehler im Crime-Fighter-Remake. Nutze vor größeren Commits oder nach Multi-File-Änderungen.
---

# Goldfisch-Review (Crime Fighter Remake)

Prüfe **ausschließlich** anhand von:
1. Aufgabenstellung (Ziel des Tasks)
2. `git diff` (bzw. geänderte Dateien)
3. `npm run check`-Ergebnis
4. `AGENTS.md`

*Ignoriere den bisherigen Chat-Verlauf und rechtfertige keine Designentscheidungen des Autors.*

## Prüfliste (nur echte Probleme melden)
1. **Architektur-Leaks:** Imports von `pixi.js`, `react`, `react-dom` oder DOM in `src/engine/` oder `src/data/`? Spiellogik im React-State? Direkte Imports in fremde Minispiel-Interna?
2. **Determinismus & Invarianten:** `Math.random()` oder unbeschränkte `dt`-Schritte in Spiellogik? Möglichkeit für `NaN`, negative Geldbeträge oder Softlocks?
3. **Speicher-/Listener-Leaks:** Fehlt in einem Minispiel das vollständige `destroy()` (Ticker, `window`/DOM-Listener, Pixi-Texturen/Container, Timer)?
4. **PixiJS-v8-Verstöße:** Veraltete v7-APIs (`beginFill`, `endFill`, `app.view`, synchrones `new Application(...)`)? Mixel-Risiko (Auflösung != `480×270` oder Farben außerhalb der Palette)?
5. **TypeScript-/Schummel-Red-Flags:** `any`, `@ts-ignore`, `@ts-expect-error` ohne Begründung, leere `catch {}`, auskommentierte/abgeschwächte Tests?
6. **Daten-Schemas:** Neue JSONs in `src/data/opportunities/` wirklich per Zod-Test abgedeckt?
7. **Scope-Creep:** Wurden Dateien außerhalb des Task-Ziels ungefragt umgebaut?

## Ausgabeformat
- **Urteil:** `OK` oder `BLOCK`
- Maximal 5 kurze Bulletpoints mit Dateipfad + Zeilennummer + konkreter Fix. Keine Fülltexte.
