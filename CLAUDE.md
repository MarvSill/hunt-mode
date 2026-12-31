# Hunt Mode

Web-App (PWA) für ein Verfolgungsspiel in der Stadt: Spieler verstecken sich, die Hunter jagen sie als Team.
Live: https://marvsill.github.io/hunt-mode/ · Repo: github.com/MarvSill/hunt-mode

## Arbeitsweise
- Besitzer: Marvin. Antworten auf Deutsch, kurz und Schritt für Schritt. Er möchte, dass Claude alles selbst erledigt.
- Ein Push auf `main` veröffentlicht automatisch (GitHub Action "App veröffentlichen": Datenbank-Migrationen, Build, GitHub Pages).
  Darum: Änderungen auf einem Branch machen, Typecheck und Tests laufen lassen, dann Pull Request.
- Nie den Supabase service_role Key oder das Datenbank-Passwort in den Code. Geheimnisse nur als GitHub Secret (`SUPABASE_ACCESS_TOKEN`).
- Spezifikation: liegt nur lokal in `docs/` (nicht im Repo). Nur ergänzen, nie Inhalte löschen. Entscheidungen: `DECISIONS.md` (geht bei Widerspruch vor).
- Keine Bezüge zu anderen Spielen, Serien oder deren Begriffen in App, Code oder Texten.

## Befehle
- `npm install` einmalig, dann `npm run dev` (App unter http://localhost:5173, nutzt die Live-Datenbank aus `.env.local`)
- `npm run typecheck` · `npm test` (Unit-Tests, vitest) · `npm run build`

## Aufbau
- `src/pages/` Bildschirme ausserhalb des Spiels (Start, Erstellen, Lobby, Karten-Editor, Regeln, Profil, Gruppen, Einführung, Datenschutz)
- `src/play/` Spielansicht je Rolle (Spieler, Hunter, Zuschauer), Chat, Notfall, Ergebnis
- `src/components/` wiederverwendbare Teile (Karte, Regel-Editor, Schnell-Einstellungen, Icons, Hilfe)
- `src/shared/` Regelwerk: `config.ts` (alle Einstellungen, zod), `presets.ts` (Vorlagen), `validation.ts`, `timeRules.ts` (Zeiten passen immer zur Spieldauer)
- `src/lib/` Supabase-Zugriff, Engine-API, GPS-Tracker
- `supabase/migrations/` Datenbank und Spiel-Engine (PL/pgSQL, läuft alle 15 s per pg_cron). Neue Änderungen immer als neue Datei `00NN_name.sql`, nie alte ändern.
- `scripts/supabase-setup.mjs` richtet Supabase aus der GitHub Action ein.

## Sprachen
- App in Deutsch, Französisch und Englisch. Neue Texte immer mit `t('Deutscher Text')` aus `src/i18n` schreiben und in `src/i18n/fr.ts` und `en.ts` ergänzen (der Test `src/i18n/i18n.test.ts` meldet fehlende). Neue Meldungen aus der Datenbank brauchen eine Regel in `src/i18n/server.ts`.

## Regeln, die gelten
- Keine Spielleitung und keine Zentrale: die App regelt alles, der Host wählt selbst eine Rolle (Spieler, Hunter, Zuschauer).
- Ein Startpunkt für alle: Spieler laufen los, Hunter warten dort bis Ende Vorsprung. Pings sind immer genau.
- Das Spiel läuft am Stück: keine Spieltage, keine jagdfreien Zeiten. Pausieren kann nur der Host (die Zeit hält an, Regeln ändern nur in der Pause).
- Der Vorsprung startet erst, wenn alle Spieler und Hunter den Sicherheitshinweis bestätigt haben.
- Fangen nur über „Fang melden“: beim Spieler erscheint sofort ein Fenster, er bestätigt (Ablehnen = kein Fang, ohne Antwort entscheidet der GPS-Abstand). Kein Fang-Code, kein QR-Code.
- Kein Verschanzen (Regel ganz entfernt).
- Begriffe: Hunter-Team, Blitzjagd, Ping, Fluchtpunkt, Nähe-Radar. Blitzjagden starten nur die Hunter; Zeitlimit 2 × Ping-Abstand (einstellbar), danach verfallen übrige Abfragen. Empfohlene Abfragen: bis 5 min Ping-Abstand 2, bis 15 min 3, darüber 4.
- Notfall geht immer an alle Hunter (und den Host); Notrufnummern je nach Land (aus der Zeitzone des Handys, `src/lib/emergency.ts`), unbekannt 112.
- Spieler sehen die Pings der anderen Spieler wie die Hunter (ohne Blitzjagd-Pings); jeder kann sie ausblenden.
- Chat: Spieler schreiben den Huntern (alle Hunter lesen mit), Hunter einem oder allen Spielern, Hunter-Team unter sich. Spieler nie mit anderen Spielern.
- Nur ein Spielfeld (kann kleiner werden) plus Gefahrenzonen; keine weiteren Gebiete. Kein Budget.
- Joker nur für Spieler (Regeneration, Hunter-Standorte, Nähe-Radar mit einstellbarem Abstand und Dauer): nach einer eingestellten Spielzeit freigeschaltet, wirken erst beim Einsetzen.
- Bei jedem Ping und jeder Blitzjagd klingelt das Handy aller Spieler (Ton, Lautstärke, Vibration stellt jeder selbst ein).
- Keinen Nähe-Alarm zwischen Spielern (entfernt).
- Keine Strafen. SOS unterbricht das ganze Spiel und alarmiert alle. Fluchtpunkt: min. 4 Kandidaten, Wahl erst bei Bekanntgabe, nur Spieler sehen ihn.
- Fluchtpunkt öffnet erst mit dem Ende der Spielzeit; danach läuft das Spiel, bis alle gefangen oder angekommen sind, höchstens die eingestellte Zeit. Ohne Fluchtpunkt: Ende mit der Spielzeit, wer frei ist, gewinnt. Fluchtpunkt ist standardmässig an (abschaltbar), die App setzt selbst 4 Kandidaten.
- Spielfeld verlassen: sofort live und Alarm (kein Countdown). Gefahrenzonen: Countdown wie bisher.
- Im Spiel nur Buchstaben statt Namen (Spieler A, B …, Hunter H1 …), überall. Namen nur in der Lobby.
- Hunter können auf der Karte zeichnen (Stift); alle Hunter sehen und ändern es, Spieler nie.
- Fortbewegung nur erlaubt/verboten (ÖV/Taxi/Auto, Velo/Trottinett), kein Live-Standort.
- Web-App: Standort nur, solange die App offen ist (Browser-Grenze). Handy-App: Standort auch im Hintergrund. Push bei gesperrtem Bildschirm fehlt noch (Android: Firebase, iPhone: Apple Developer Program) – Marvin hat es vorerst zurückgestellt.
