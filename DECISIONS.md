# Entscheidungen und Annahmen

Abweichungen von der Spezifikation und Annahmen, wo sie nichts festlegt.

## Bauplan

1. Fundament: Konten, Profil, Regelwerk, Presets, Prüfung, Spiel erstellen/beitreten, Lobby (**erledigt**)
2. Karte: Spielfeld, Zonen, Sperrzonen, Exitpoint, Startprüfungen, Standort-/Gerätecheck
3. Spiel-Engine: Start, Vorsprung, Spieltage, Silent-Pings, Live-Fenster, Ausserhalb, Pause, Notfall
4. Speedhunt, Fang (QR), Exitpoint, Spielende
5. Verschanzen, ÖV, Budget, Teambildungs-Alarm
6. Joker, Boni, Challenges
7. Strafen, Verstoss-Fälle, Spielleitungs-Cockpit, Live-Regeländerung
8. Gruppen, Einladungslinks, Chat, Push, Zuschauer, Replay, Statistik
9. Feinschliff, i18n, Konto löschen/Datenexport, optional native App

## Technik

- **PWA statt Expo/React Native** (Kapitel 12 empfiehlt Expo). Grund: Freunde sollen ohne App Store
  mitspielen. Folge: Im Browser läuft die Ortung nur, solange die App offen ist. Falls nötig wird
  derselbe Code in Schritt 9 mit Capacitor als native App mit Hintergrund-Ortung verpackt.
- **Ein Paket statt Monorepo.** Die Regel-Logik liegt UI-frei in `src/shared/` und kann später in
  eine Engine (Supabase Edge Functions/pg_cron oder eigener Dienst, Entscheidung in Schritt 3) wandern.
- Schreibzugriffe auf Spiele und Teilnehmende nur über Datenbank-Funktionen (RPC), Lesen über RLS.
- Notfallkontakt liegt in eigener Tabelle `profile_private`, nur für die Person selbst lesbar.

## Annahmen zum Regelwerk

- `ping.align_to_full_hour` (Hinweis in Kapitel 9) ist nicht im Parameterkatalog; es gilt `time.align_to_full_hour`.
- Kurze Presets: Werte, die länger als ein Spieltag wären (Challenge-Ankündigung, Zonen-Ankündigung,
  Verschanzen-Erkennung), wurden auf passende Werte verkürzt.
- „Nicht 2x gleiches Ziel / parallel 2: aus“ = `no_consecutive_same_target` aus und `max_parallel` 1.
- Konsistenzregel „mehr als 1 Speedhunt pro Spieler und Spieltag“: geprüft als Tageskontingent > Anzahl Spieler.
- Ein Rollenwechsel durch den Host setzt „bereit“ zurück, damit jede Person ihre Rolle bestätigt.
- Beitreten verlangt bestätigte E-Mail, vollständiges Profil und Notfallkontakt (Kapitel 20.1, für alle Rollen).

## Engine (Schritte 3 bis 8)

- Die ganze Spiellogik läuft in der Datenbank (PL/pgSQL): `tick_game()` wird von pg_cron alle 15 s,
  bei jedem Standort-Update und von offenen Apps aufgerufen. Damit muss niemand einen Server betreiben,
  und kein Handy kann Regeln umgehen. Clients schreiben nur über geprüfte Funktionen.
- Sichtbarkeit (Kapitel 5.2) entscheidet eine Funktion `game_state()`: Spieler sehen nur sich selbst,
  die Taskforce Pings und Live-Fenster, die Spielleitung alles inklusive echter Position hinter Fake-Pings.
- Spielzeit = echte Zeit + Vorlauf. Im Probelauf verschiebt „Vorspulen“ den Vorlauf in 5-Minuten-Schritten,
  damit alle Timer in der richtigen Reihenfolge feuern; letzte Positionen gelten dabei als aktuell.
- Fang-Code: 6 Ziffern, alle 30 s neu, vorheriger Code bleibt 30 s gültig. Ohne Kamera: Code eintippen.
- Automatische Spielleitung entscheidet im Zweifel für die Spieler (Challenge-Fotos zählen, bestrittener
  Fang gilt nur bei passendem GPS-Abstand). Mit menschlicher Spielleitung wartet eine Strafe nach einer
  Erklärung auf die Entscheidung.
- Punkte (Siegmodus „punkte“): 10 pro überlebte Stunde, 50 für den Exit, 20 pro geschaffte Challenge;
  Hunter bekommen ihr Kopfgeld. Annahme, die Spezifikation legt keine Formel fest.
- Joker „nach Wahl“: der Spieler wählt beim Einsetzen aus den erlaubten Typen.

## Grenzen der Web-App (bekannt)

- Der Browser sendet den Standort nur, solange die App offen und sichtbar ist (Bildschirm bleibt dank
  Wake Lock an). Echte Hintergrund-Ortung und Push bei geschlossener App braucht die native Verpackung
  (Capacitor), die mit demselben Code möglich ist. Meldungen kommen bei offener App mit Ton/Vibration
  und als Systembenachrichtigung.
- NFC, Bluetooth-Fang und Handschellen sind in den Regeln wählbar, aber nur QR und Bestätigung sind gebaut.
- Kartenkacheln kommen von OpenStreetMap und werden für Funklöcher zwischengespeichert; für viele Spiele
  später einen eigenen Kachel-Anbieter nehmen (OSM-Nutzungsregeln).
- Nur Deutsch; die Texte sind für weitere Sprachen nicht ausgelagert.

## Noch offen in Schritt 1

- Balance-Einschätzung (Kapitel 25, SOLL) braucht die Spielfeldfläche, kommt mit der Karte.
- „Ausgeglichene“ Zufallsverteilung nach bisherigen Rollen braucht Spielhistorie (ab Schritt 8).
- Benutzername ändern (alle 30 Tage), Konto löschen, Datenexport, Apple/Google-Login, Captcha: spätere Schritte.
- Serverseitige Prüfung der Konfiguration beim Start kommt mit der Engine (Schritt 3).

## Betrieb

- Hosting auf GitHub Pages statt Vercel: braucht kein weiteres Konto. Dafür muss das Repository öffentlich sein
  (im Code stehen keine Geheimnisse; der Publishable key landet ohnehin im Browser).
- Supabase wird per Access Token aus der GitHub Action eingerichtet (`scripts/supabase-setup.mjs`).
  Bereits eingespielte Migrationen merkt sich die Tabelle `hm_migrations`.
- Keine Bestätigungsmail bei der Registrierung (Spezifikation verlangt sie): Der Gratis-Mailversand von Supabase
  stellt nur an Team-Mitglieder zu. Mit eigenem SMTP wieder einschaltbar. „Passwort vergessen“ braucht ebenfalls SMTP.

## Karte und Zonen (Migration 0008)
- Spielfeld-Zonen haben Phasen statt nur Spieltage: `zone.shrink_every_minutes = 0` heisst eine Phase pro Spieltag, sonst alle X Minuten eine neue Phase. `day_index` einer Zone ist die Phase. Stand in `games.state_json` (`phase`, `next_phase_at`).
- Der Editor führt Schritt für Schritt: Spielfeld (Kreis, Rechteck, eigene Form), Treffpunkt, HQ, Exit, Verkleinerung mit Vorschau, Gefahrenzonen, weitere Zonen.
- Sektion, Startzone, Center, Kern, Aussen, Sicher und Sperrzone müssen im Spielfeld (Phase 1) liegen, ein Phasen-Spielfeld im vorherigen. Was hinausragt, wird beim Zeichnen zugeschnitten (Turf). Treffpunkt und Exit müssen im Feld liegen; `start_game` prüft das nochmals.
- Sperrzonen haben eine Art (Strasse, Gleise, Gewässer …) und werden rot schraffiert mit Warnsymbol gezeigt. Vorschläge kommen aus OpenStreetMap (Overpass-API), Linien werden als Band mit Breite übernommen.

## Runde 3 (Migration 0009)
- Zeitlogik in `src/shared/timeRules.ts`: Höchstwerte für Eingaben (`timeLimits`) und automatische Korrektur (`fitTimes`), eingebaut in `validateConfig` als "autofix". Vor dem Start speichert die Lobby korrigierte Werte. Regeln deaktivierter Funktionen werden nicht geprüft.
- Notfall: an alle Hunter (und Spielleitung); Hunter sehen den Notfallkontakt nur bei offenem Notfall; die Person beendet Fehlalarme selbst. Nummern 117/144/112.
- Ausserhalb der Zone immer live (Option `out_of_bounds.live_visible` wird ignoriert und ist ausgeblendet).
- Chat: Kanal "spieler" nur noch für die Spielleitung, Ankündigungen nur Spielleitung (oder ein nicht mitspielender Host). `communication.player_to_player` ist ausgeblendet.
- Joker: `joker.available_after_minutes`; Vergabe einmal pro Spieltag über `state_json.joker_day` im Tick.

## Runde 4: Übersicht und Play Store (Migration 0010)
- Neues Design: Farbverlauf als Akzent, Icons in der unteren Leiste, Schalter statt Kästchen, aufklappbare Bereiche mit Kurzfassung.
- Einführung (5 Seiten) beim ersten Start, später unter Start > ? oder Profil > So funktioniert Hunt Mode. Gemerkt in `localStorage` (`hm-intro-seen`).
- Spiel erstellen ist eine Seite in drei Schritten: Name, Spielart (Vorlage), Anpassen (freiwillig, zugeklappt). "Eigenes Spiel" als eigener Einstieg entfällt; weicht die Konfiguration von der Vorlage ab, wird das Spiel als `eigenes` gespeichert.
- Lobby: Code gross oben, für den Host eine Start-Checkliste (Karte, Einladen, Rollen, Bereit), Regeln in Klartext (`RulesSummary`).
- Spielansicht: Tabs unten wie in einer App, SOS-Knopf oben rechts mit Bestätigung und Notrufnummern, nur eine Meldung gleichzeitig. Kein waagrechtes Scrollen mehr.
- Untere Leiste nur auf den Hauptseiten (Start, Beitreten, Gruppen, Profil).
- Play Store: Konto löschen (`delete_my_account`, eigene Spiele werden mitgelöscht, Gruppen gehen an das älteste Mitglied), öffentliche Seite `/datenschutz`, PNG-Icons (192, 512, maskable) im Manifest. Für den Store selbst fehlen noch: Google-Play-Entwicklerkonto (einmalig 25 USD) und das Verpacken als TWA (z. B. mit PWABuilder), inklusive `assetlinks.json` auf der Domain.

## Runde 5: eigenständiges Spiel (Migration 0012)
- Kein erkennbarer Bezug zu anderen Spielen oder Serien: keine Vorlagen nach Städten, keine solchen Texte. Übrig bleiben die Vorlagen Schnell 90 min, Stadtabend 3 h und Wochenende 24 h. Gespeicherte Spiele mit alten Vorlagen gelten als `eigenes`.
- Eigene Begriffe: Hunter-Team (statt Taskforce), Blitzjagd (statt Speedhunt), Ping, Fluchtpunkt (statt Exitpoint), Schutzschild (Joker, nicht fangbar). Intern heissen Tabellen und Felder weiter `speedhunt`, `taskforce`, `exit`, `catch_free`.
- Keine Spielleitung mehr (Rolle `gm` entfernt). Der Host wählt in der Lobby selbst eine Rolle und gilt immer als bereit. Strafen und bestrittene Fänge entscheidet immer die App. Funktionen der Spielleitung (Pause, Freigaben, Sonder-Ping, Joker vergeben, Live-Regeln) sind auf dem Server gesperrt. Der Host kann das Spiel abbrechen und im Probelauf vorspulen.
- Das Spiel läuft am Stück: keine Spieltage (intern immer `game.days = 1`), keine jagdfreien Zeiten, keine Pause. Blitzjagden gelten fürs ganze Spiel, das Spielfeld wird alle X Minuten kleiner.
- Notfall: geht an alle Hunter und an den Host. Nur die Jagd auf die betroffene Person wird ausgesetzt, das Spiel läuft weiter. Den Notfallkontakt sehen Hunter und Host nur bei einem offenen Notfall.
- Challenges, Boni (Fake-Ping, Hotel) und die Schonzeit nach einer Blitzjagd sind entfernt. Ebenso Filmpflicht, Gegenstände-Limit und tägliche Einsatzbesprechung.
- Joker: beim Erstellen eine Liste, pro Eintrag Art, Wirkdauer und Freischaltzeit (`joker.types[].after_minutes`). Zu dieser Spielzeit bekommt jeder freie Spieler den Joker einmal; vergebene Einträge merkt sich `games.state_json.jokers_granted`.
- Chat: `sp:<spieler>` ist das Gespräch eines Spielers mit allen Huntern, `spieler` schreiben die Hunter an alle Spieler, `taskforce` ist der Kanal der Hunter. Spieler schreiben nie mit anderen Spielern. Ankündigungen schreibt niemand mehr; automatische Meldungen kommen unter "Meldungen". Neue Nachrichten lösen eine kurze Meldung beim Empfänger aus.
- Repository und Adresse heissen `hunt-mode`. Die Spezifikation liegt nur noch lokal in `docs/` (nicht auf GitHub), weil sie sich auf eine Vorlage bezieht.

## Runde 6: ohne Budget (Migration 0013)
- Budget ist ganz entfernt: keine Einstellung, keine Anzeige, kein "Kauf melden", kein Kauf-Ping. Noch nicht gestartete Spiele haben es ausgeschaltet, `make_purchase` ist auf dem Server gesperrt. Die Tabelle `purchases` bleibt für alte Spiele stehen.

## Runde 7: nur ein Spielfeld (Migration 0014)
- Es gibt nur noch ein Spielfeld (es kann weiterhin alle X Minuten kleiner werden), dazu Gefahrenzonen und die Punkte Treffpunkt, HQ und Fluchtpunkt.
- Entfernt: Kern- und Aussengebiet (eigene Ping-Abstände, `ping.zone_overrides`), Center (`transport.forbidden_in_zone_types`), Sektionen pro Spieler (`zone.sections_per_player`, `zone.release_on_catch`), Startzone und Schutzzone. Bestehende Zonen dieser Art sind gelöscht, `save_map` speichert sie nicht mehr.

## Runde 8: Alarm, Blitzjagd nur durch Hunter, ohne Schutzschild (Migration 0015)
- Bei jedem Ping bekommen alle Spieler eine Meldung, der gepingte Spieler "Du wurdest gepingt". Bei jeder Blitzjagd (Start und jede Abfrage) ebenso. Das Handy klingelt, vibriert und zeigt die Meldung. Jeder Spieler stellt Ton (an/aus), Klingelton, Lautstärke und Vibration im Spiel unter Aktionen selbst ein; gespeichert nur auf dem Gerät (`localStorage` `hm-alarm`). Die Einstellung "Spieler merkt den Ping" gibt es nicht mehr. Grenze: nur solange die App offen ist; iPhones vibrieren im Browser nicht.
- Blitzjagden starten nur die Hunter: keine Zufalls-Blitzjagden, keine Straf-Blitzjagden. Die mittlere Strafstufe ist "15 min live sichtbar" (`live_standort`).
- Eine Blitzjagd hat kein Zeitlimit (`deadline_at` leer): sie endet nach der letzten Abfrage oder beim Fang.
- Der Joker "Schutzschild" ist entfernt; es bleiben Regeneration und Hunter-Standorte. Joker werden nach der eingestellten Zeit freigeschaltet und wirken erst, wenn der Spieler sie einsetzt.
- "Teambildungs-Alarm" heisst jetzt Nähe-Alarm.
- Jede Einstellung beim Erstellen hat ein ⓘ mit Erklärung (`QUICK_HELP` in `src/shared/help.ts`).
- Spiel erstellen hat jetzt 4 Schritte: Name, Spielart, Anpassen, Karte. Nach "Weiter zur Karte" öffnet sich der Karten-Editor im Einrichtungs-Modus (`/spiel/<id>/karte?neu=1`); "Fertig" speichert und führt in die Lobby. Den Code zum Einladen zeigt die Lobby erst, wenn ein Spielfeld gezeichnet ist.

## Runde 9: ein Startpunkt, keine Zentrale, genaue Pings (Migration 0016)
- Spieler und Hunter starten am selben Startpunkt (Zone `treffpunkt`, angezeigt als "Startpunkt"). Ein eigenes HQ gibt es nicht mehr; `save_map` legt den Wartebereich der Hunter (`hq`, Radius `start.hq_radius_m`) automatisch an den Startpunkt. Dort warten die Hunter während des Vorsprungs. Der Startpunkt ist Pflicht.
- Die Rolle "Zentrale" ist entfernt (wird zu Hunter). Alle Hunter jagen gemeinsam unterwegs. "Zentrale muss besetzt sein" entfällt.
- Pings zeigen immer den genauen Ort: die Einstellung "Ungenauigkeit" (`ping.precision_blur_m`) ist entfernt.
- Joker Regeneration: solange er wirkt, wird der Spieler nicht gepingt und keine Blitzjagd auf ihn ist möglich. Einsetzen geht nicht, solange irgendeine Blitzjagd läuft.
- Joker Hunter-Standorte: beim Einsetzen einmaliger Ping aller Hunter (Standort in diesem Moment, nicht live). Die Punkte bleiben mit Uhrzeit bis Spielende auf der Karte des Spielers.
- Spielfeld verlassen: beim 1. und 2. Mal Alarm (kritisch, mit Klingelton) und Countdown (`out_of_bounds.grace_seconds`, Standard 60 s), groß in der Spieler-Ansicht. Ist der Spieler danach nicht zurück, sehen ihn die Hunter live. Ab dem 3. Verlassen sofort live ohne Countdown (`participants.out_exits`). Das Limit "zu lange draussen = gefangen" bleibt.
- Gefahrenzone betreten: gleiche Regel wie beim Verlassen des Spielfelds, eigene Zählung (`participants.danger_exits`): 1. und 2. Mal Alarm und Countdown, danach live (Live-Fenster `gefahrenzone`); ab dem 3. Mal sofort live; zu lange drin (`out_of_bounds.max_minutes`) hat dieselbe Folge wie ausserhalb (Standard: gefangen). Gefahrenzonen mit "Überqueren erlaubt" bleiben ausgenommen. "Sperrzone zählt als ausserhalb" entfällt.

## Runde 10: keine Strafen, Fortbewegung, Nähe-Alarm, SOS, Fluchtpunkt (Migration 0017)
- Keine Strafen: `create_violation` erfasst nichts mehr; die Strafstufen und das Strafen-Kapitel der Regeln sind entfernt. Folgen gibt es nur, wo sie zum Spiel gehören: zu lange ausserhalb, in einer Gefahrenzone oder verschanzt = gefangen. Ein Hunter, der den Startpunkt während des Vorsprungs verlässt, bekommt nur einen Alarm (höchstens einmal pro Minute).
- Fortbewegung: zwei Schalter, "ÖV, Taxi und Auto" und "Velo und Trottinett". Kein Anmelden, kein Live-Standort, keine Erkennung (`check_transport` tut nichts). Es gilt Fairplay.
- Nähe-Alarm: beide Spieler bekommen einen Alarm mit dem Standort des anderen und einen Countdown (`proximity.warn_minutes`, Standard 2 min). Sind sie danach noch zu nahe, bekommen die Hunter den Ping beider. Ab der Bekanntgabe des Fluchtpunkts aus.
- SOS: unterbricht das ganze Spiel (`games.paused_at`), Alarm an alle mit Standort; alle sehen offene Notfälle. Ist kein Notfall mehr offen, geht das Spiel weiter (`resume_internal`), die unterbrochene Zeit wird angehängt. Den Notfallkontakt sehen weiterhin nur Hunter und Host. Das ist die einzige Unterbrechung im Spiel.
- Fluchtpunkt: mindestens 4 Kandidaten. Alle bleiben während des Spiels verborgen; erst bei der Bekanntgabe wählt die App zufällig einen (bevorzugt im aktuellen Spielfeld). Nur die Spieler sehen ihn, alle denselben; die Hunter nie. Die automatische Verkleinerung zielt deshalb auf die Mitte des Spielfelds.
- Verkleinerung ohne Extra-Zeit: die Ankündigung reicht, danach gilt sofort die Regel "Spielfeld verlassen".
- Verschanzen bleibt (Frage "Bist du verschanzt?" oder selbst melden, Uhr, danach gefangen); die Sperre für die Rückkehr an denselben Ort entfällt.

## Runde 11: Deutsch, Französisch, Englisch
- Jede Person wählt ihre Sprache selbst (Anmeldung und Profil); gespeichert auf dem Gerät (`localStorage` `hm-lang`) und im Profil (`profiles.locale`). Ohne Wahl gilt die Sprache des Handys.
- Texte stehen im Code auf Deutsch und laufen durch `t('…')` (`src/i18n`). Der deutsche Text ist der Schlüssel in `fr.ts` und `en.ts`. Feste Listen auf Modulebene sind mit `lazy(…)` umhüllt, damit sie beim Lesen übersetzt werden. Ein Test prüft, dass jeder Text übersetzt ist und die Platzhalter stimmen.
- Meldungen und Fehler vom Server bleiben in der Datenbank deutsch und werden auf dem Handy mit Mustern übersetzt (`src/i18n/server.ts`). So bekommt jede Person sie in ihrer Sprache, auch im selben Spiel. Neue Server-Texte brauchen dort eine Regel.
- Vor dem Start sieht der Host alle Zonen seiner Karte (auch Fluchtpunkt-Kandidaten), ab Spielstart gelten für ihn die normalen Sichtregeln (Migration 0018).

## Runde 12: Fluchtpunkte innen, Gefahrenzonen nur für echte Gefahren (Migration 0019)
- Fluchtpunkt-Kandidaten müssen in der innersten Zone liegen (Spielfeld der letzten Phase). Der Karten-Editor setzt sie automatisch dort und meldet einen Fehler, sonst lehnt der Server den Start ab. Die automatische Verkleinerung zielt im Editor wie auf dem Server auf die Mitte des Spielfelds.
- Gefahrenzonen nur für aussergewöhnlich gefährliche Orte: Autobahnen, Bahngleise, grosse Gewässer (ab 2 ha) und "andere aussergewöhnliche Gefahr" von Hand. Keine Schulen, Strassen, kleinen Gewässer, Baustellen, Kitas, Bahnhöfe oder Einkaufszentren mehr: jeder trägt die Verantwortung für sich.
- Vorschläge aus OpenStreetMap lassen Strecken auf Brücken oder in Tunneln weg und schneiden Unterführungen, Brücken und Stege (16 m breit) aus den Gefahrenzonen aus.

## Runde 13: moderne Karte und Nummern
- Spielkarte und Wiederholung mit MapLibre (Stile von OpenFreeMap und CARTO, ohne Konto). Jede Person wählt Stil (automatisch, Stadt in 3D, Klar und ruhig, Nacht) und 3D an/aus selbst, gespeichert auf dem Gerät (`localStorage` `hm-map`). Der Karten-Editor bleibt Leaflet (Zeichnen mit Geoman), bekommt aber den gewählten Stil als flache Grundkarte.
- Feste Nummern ab Spielstart (Migration 0020, `participants.tag`): Spieler 1, 2, 3 …, Hunter H1, H2 … in der Reihenfolge der Lobby. Die Nummer steht in jedem Punkt auf der Karte (Pings, Positionen, Hunter-Standorte-Joker) und neben den Namen. Sie bleibt, auch wenn jemand gefangen wird.
- Kartenart auf jeder Karte wählbar (Auswahl oben links, auch im Karten-Editor, Wechsel sofort). Neuer Standard ist "Klassisch" mit der gewohnten OpenStreetMap-Karte und flacher Ansicht; "Automatisch" wählt am Tag "Klar und ruhig" statt 3D. Grund: die dunkle Karte war schlecht lesbar.

## Runde 14: Rückmeldungen aus dem Testspiel (Migration 0022)
- Spielzeit gilt alles inklusive: sie zählt ab dem Start, der Vorsprung ist ein Teil davon, und das Spiel endet pünktlich ohne Nachspielzeit (`ends_at = deadline_at = start_at + duration`). Gejagt wird `duration - head_start` (mindestens 5 min, `hunt_minutes`). Alle Zeiten der Jagd (Pings, Verkleinerung, Joker, Fluchtpunkt) müssen in diese Jagdzeit passen. "Ankunftsfrist nach Ende" ist fest 0.
- Nach dem Vorsprung kommt sofort ein Ping für alle Spieler, danach im eingestellten Abstand. "Erster Ping nach dem Vorsprung" ist entfernt (fest 0).
- Fluchtpunkt: Bekanntgabe X min vor Schluss (`exit.reveal_minutes_before_end`, Standard 10), nutzbar erst Y min vor Schluss (`exit.usable_minutes_before_end`, Standard 2, höchstens X). Gerettet ist, wer zwischen Freigabe und Spielende frei im Kreis ist; wer schon vorher dort steht, zählt ab der Freigabe. Die Spieler sehen einen Countdown bis zur Freigabe und bekommen bei der Freigabe einen Alarm.
- Blitzjagd startet auf der Karte (Knopf unten links), mit Ziel wählen und einmal bestätigen. Beim Start kommt sofort die erste Abfrage; jede weitere mit einem Tippen auf der Karte. Nie zweimal hintereinander dieselbe Person, auch wenn nur noch eine frei ist.
- Spieler haben Buchstaben (A, B, C …), Hunter H1, H2 … Pings sind je Spieler nummeriert (A1, A2 …) und in der Farbe des Spielers. Der neueste Ping je Spieler ist gelb umrandet, Blitzjagd-Pings rot. Jeder wählt auf der Karte selbst: nur letzter, letzte 3, alle oder eine eigene Anzahl (gespeichert auf dem Gerät, `hm-pings`).
- Karte kann immer nach Norden zeigen (Knopf N, `hm-map.north`).
- Countdown ausserhalb des Spielfelds oder in einer Gefahrenzone läuft auch ab, wenn das Handy keinen neuen Standort schickt (Tick prüft mit dem letzten Standort).
- Zu Beginn jedes Spiels bestätigt jede Person einen Sicherheitshinweis (nur ein Spiel, auf eigene Gefahr; gespeichert auf dem Gerät).
- Chat: Hunter sehen zuerst "Alle Nachrichten" (auch die der Spieler) und können durch Antippen im passenden Chat antworten; neue Nachrichten zeigen einen Punkt am Chat-Tab und klingeln in der Handy-App. Nachrichten werden zusätzlich alle 10 s abgefragt.
- Handy-App: wichtige Meldungen kommen immer auch als Benachrichtigung des Handys (Ton und Vibration vom Handy), im Hintergrund alle. Der Spielstand wird auch im Hintergrund alle 10 s und nach jedem gesendeten Standort geholt. Neuer Android-Kanal `hunt-alarm-v2` mit höchster Wichtigkeit.
- Karten-Editor: eigener Standort als blauer Punkt; Spielfeld-Kreis um den eigenen Standort; Startpunkt "hier"; Zonen haben keine Namen mehr (kein Namensfeld); Schritt "Kleiner werden" kommt vor den Fluchtpunkten; Fluchtpunkte lassen sich nacheinander antippen und müssen in der kleinsten Zone liegen. Die Liste heisst "Alles auf der Karte".
- Neue Spielart "Eigenes Spiel": wer eine Vorlage verändert, spielt automatisch ein eigenes Spiel.
- Wiederholung: neben dem Schnelldurchlauf Ping für Ping durchklicken.
- Vergangene Spiele löschen: der Host löscht das Spiel für alle, alle anderen entfernen es aus ihrer Liste (`delete_game`).
- Fluchtpunkte in einer Gefahrenzone oder ausserhalb der kleinsten Zone verschiebt der Karten-Editor automatisch an die nächste erlaubte Stelle (mit etwas Abstand zum Rand und zu anderen Fluchtpunkten), beim Antippen, Verschieben, nach neuen Gefahrenzonen und nach Änderungen der Verkleinerung.

## Runde 15: zweites Testspiel (Migration 0023)
- Pause: Wer das Spiel erstellt hat, kann es pausieren (mit freiwilligem Grund) und fortsetzen. Die Zeit hält an: Spielende, Pings, Countdowns, Verkleinerung und Joker verschieben sich um die Pause (`host_pause`, `host_resume`, `resume_shift`). Während einer Pause des Hosts lassen sich die Regeln ändern; die Zeiten werden dann ab dem Start neu berechnet (bisherige Pausen zählen nicht mit). Ersetzt "keine Pause" aus Runde 11. `games.pause_kind`: `notfall` (SOS), `host`, `sicherheit`. Ein Notfall beendet nie eine Pause des Hosts.
- Sicherheitshinweis: jede Person (Spieler, Hunter) bestätigt ihn im Spiel, gespeichert in der Datenbank (`participants.safety_ok_at`). Der Vorsprung startet erst, wenn alle bestätigt haben; bis dahin steht die Zeit still (`pause_kind = sicherheit`). Der Host sieht, wer fehlt, und kann notfalls trotzdem starten.
- Fangen: kein QR-Code mehr. Immer beide Wege, jeder für sich: der Hunter gibt den 6-stelligen Zahlencode des Spielers ein (gilt sofort) oder meldet "Spieler X gefangen" und der Spieler bestätigt oder lehnt ab. Ablehnen heisst: der Fang gilt nicht. Ohne Antwort entscheidet wie bisher der GPS-Abstand. `catch.method` ist fest `['qr', 'touch_confirm']` ('qr' heisst intern weiter so, ist aber der Zahlencode).
- Spiel abgebrochen: keiner hat gewonnen, niemand gilt als verloren.
- Regeneration-Joker: keine Pings und keine Blitzjagd auf den Spieler, Fangen geht aber weiterhin (so war es schon, jetzt steht es im Text).
- Wiederholung zeigt den ganzen Weg jeder Person ab Spielstart (ein Punkt alle 10 s, die genaueste Messung), nicht nur die Pings. Die Standortdaten werden wie bisher nach 30 Tagen gelöscht. (Ersetzt in Runde 16b: sie bleiben erhalten.)
- Chat: Spieler haben genau einen Verlauf mit den Huntern (ihre Nachrichten, Antworten der Hunter und Nachrichten an alle). Hunter sehen je Spieler denselben Verlauf.
- Hunter sehen einen Timer bis zum nächsten Ping (auf der Karte und unter Aktionen). Spieler ausserhalb des Spielfelds oder in einer Gefahrenzone: das Handy vibriert ohne Pause, bis sie wieder drin sind. Ist GPS aus, kommt seit 3 min kein Standort an oder sind Benachrichtigungen aus, erscheint ein grosser Hinweis.
- Pings auf der Karte als Kartennadel aus einem Guss (abgerundetes Schild, weich auslaufende Spitze, feiner Zielpunkt): die Spitze zeigt genau auf den Ort (`src/lib/pin.ts`). Beschriftungen auf Karten immer dunkel mit heller Schrift.
- Spiel erstellen: Grundeinstellungen sind die des zuletzt erstellten Spiels. Eigene Varianten lassen sich speichern (`config_templates`, nur für die eigene Person). Vergangene Spiele haben "Nochmal spielen": gleiche Einstellungen und, wenn man es bei der Rückfrage wählt, dieselbe Karte (`copy_map`; Stufen der automatischen Verkleinerung entstehen beim Start neu). Termin als Datum und Uhrzeit nebeneinander.
- Gruppen: vergangene Spiele stehen im "Verlauf", ohne Beitreten-Knopf.
- Karten-Editor beginnt immer bei Schritt 1 und springt nie von selbst weiter. Empfohlene Fläche nach Marvins Formel: `2 km² × (Ping-Abstand ÷ 4 min)^0,84 × (Anzahl Pings ÷ 5)^0,5 × ((Spieler + Hunter) ÷ 2)^0,3 × Fortbewegung`, Anzahl Pings = Spieldauer ÷ Ping-Abstand, Fortbewegung zu Fuss 1, Velo/Trottinett 2, ÖV 3 (schnellstes erlaubtes Mittel). Die App erstellt auf Wunsch einen Kreis oder ein Rechteck (3 : 2) mit dieser Fläche; selbst zeichnen geht weiterhin. Hinweis: nur ein Richtwert, die Umgebung zählt mit. Die Grösse des Spielfelds ist mit Marvin abgestimmt (erledigt).
- In der Kopfzeile heisst es "Spielfeld-Stufe 1/4" statt "Phase 1/4": die Stufe der Verkleinerung des Spielfelds.
- Push-Nachrichten (Alarm bei gesperrtem Bildschirm, auch wenn die App beendet ist) sind noch nicht gebaut: Android braucht ein Firebase-Projekt von Marvin, das iPhone das Apple Developer Program (99 USD/Jahr). Marvin hat am 2026-11-11 entschieden: vorerst nicht. Standort im Hintergrund gibt es in der Handy-App schon.
- Pings nie verschoben: Der Server nimmt für einen Ping den genauesten echten Messpunkt der letzten 20 Sekunden (vorher Median von Breite und Länge einzeln über 30 s, was einen Punkt ergeben konnte, an dem niemand war). Auf dem iPhone misst die App immer mit "Best" und Aktivität "Fitness" (zu Fuss), nie mit "Navigation", damit iOS den Standort nicht auf Strassen zieht (Patch des Plugins in `patches/`, angewendet mit `patch-package` beim `npm install`). Ist der Standort ungenauer als 150 m, kommt ein grosser Hinweis, "Genauer Standort" einzuschalten.

## Runde 16 (2026-11-12)
- Spieler sehen die Pings der anderen Spieler, sobald die Hunter sie sehen. Ausgenommen: Blitzjagd-Pings der anderen. Zweck: sich besser auf der Karte verteilen.
- Jeder Spieler wählt selbst: nur letzter / letzte 3 / alle / eigene Anzahl Pings, und ob die Pings der anderen Spieler sichtbar sind (nur auf dem eigenen Gerät).
- Neuer Joker „Nähe-Radar“ 📡: beim Erstellen werden Abstand (50–500 m, Standard 500 m) und Dauer eingestellt. Solange er wirkt, sieht der Spieler nur, ob ein Hunter näher ist (nie wo). Kommt ein Hunter nah, klingelt das Handy laut wie bei einer Blitzjagd. Zählt Hunter mit Standort der letzten 10 min.
- Joker „Richtung zum nächsten Hunter“ wird nicht gebaut (Marvin).
- Der Nähe-Alarm (zwei Spieler zu nahe beieinander) ist ganz entfernt (Marvin): keine Warnung, kein Ping an die Hunter, keine Einstellung mehr. Migration 0024 nimmt die Prüfung aus dem Spieltakt und löscht Funktion und Tabelle. Frühere Einträge zum Nähe-Alarm gelten nicht mehr.
- Nachtrag (0025): Mit dem Nähe-Alarm fällt auch „Ab jetzt dürft ihr auch zusammen sein“ in der Fluchtpunkt-Meldung und in den Hilfetexten weg. Hilfetexte sagen nicht mehr „ohne Pause“ (der Host kann pausieren, die Pause wird angehängt).
- Nachtrag (0026): Nähe-Radar klingelt jedes Mal, wenn ein Hunter neu nah kommt (nicht erneut, solange er nah bleibt; eine kurze GPS-Lücke zählt nicht als weg). Alle Teilnehmenden senden ihren Standort fix alle 5 s (Einstellung „GPS-Intervall“ entfernt, Marvin). Die Wege werden fix 30 Tage nach Spielende gelöscht (Einstellung „Standortdaten löschen nach“ entfernt, Marvin, wegen 500 MB Gratis-Speicher bei Supabase). Jeder Teilnehmende kann bei einem vergangenen Spiel „Für immer behalten“ drücken (und wieder aufheben, solange es jünger als 30 Tage ist); dann wird bei diesem Spiel nichts gelöscht. Mit einem gelöschten Spiel verschwinden die Daten weiterhin.

## Runde 17 (2026-11-14)
- Sprache wird beim allerersten Öffnen gewählt (eigener Bildschirm vor der Anmeldung), zusätzlich oben im Profil-Formular. Beispiel-Benutzername ohne echten Namen („fuchs_92“).
- Spielfeld verlassen: kein Countdown mehr. Sofort live für die Hunter, Alarm und Dauer-Vibration, bis man zurück ist. Gefahrenzonen behalten den Countdown (Marvin). Migration 0027.
- Fluchtpunkt: öffnet erst, wenn die Spielzeit abgelaufen ist. Danach läuft das Spiel weiter, bis alle Spieler gefangen oder angekommen sind, höchstens die eingestellte Zeit („Danach höchstens“, 5–240 min, Standard 60; Marvin wollte eine Höchstzeit). Wer dann nicht angekommen ist, hat verloren. Ohne Fluchtpunkt endet das Spiel mit der Spielzeit; wer noch frei ist, gewinnt, sonst die Hunter. Die Einstellung „nutzbar ab vor Schluss“ entfällt (fest 0). Ersetzt die Regeln zum Fluchtpunkt aus 0022.
- Blitzjagd: jede weitere Abfrage wird wie der Start mit „Ja“ bestätigt.
- Karte: nur ein Norden-Knopf (N), kein Kompass, kein Standort-Knopf, kein 3D-Knopf (3D mit zwei Fingern, Häuser erscheinen beim Neigen). Kleine Karte: Infos über und unter der Karte; grosse Karte: eigener Buchstabe, Zeit, nächster Ping, Radar, SOS oben; Joker, Fang-Code (Spieler) bzw. Blitzjagd, Fangen (Hunter) unten. „gesendet vor“ entfernt. Meldungen lassen sich wegwischen (nur auf dem eigenen Gerät).
- Karten-Editor: Spielfeld mit − / + verkleinern und vergrössern. Fluchtpunkte müssen mit dem ganzen Ankunftskreis in der innersten Zone liegen und werden sonst automatisch verschoben. Fehler der Karte erscheinen schon beim Speichern.
- Laufendes Spiel: auf Start, Gruppen, Profil und den Spielseiten grosse Meldung „Zurück ins Spiel“; mit „Nicht jetzt“ bleibt ein roter Balken.
- Chat wie bei WhatsApp: Liste aller Chats (letzte Nachricht, Zeit, ungelesen), antippen öffnet.
- Antippen-Vibration nur in der Handy-App und nur, wenn sie auf dem Handy eingeschaltet ist (iPhone: System-Haptik; Android: Haptisches Feedback). Alarm-Ton auf dem iPhone auch bei Stumm-Schalter.
- Offen (Vorschlag an Marvin): was aus „Aktionen“ der Spieler wohin kommt; wie die App selbsterklärender wird; Sprachkanal für Hunter (Empfehlung: nicht in die App).
- Nachtrag Runde 17 (Marvin): Standardsprache = Sprache des Handys, sonst Englisch (nicht mehr Deutsch). Kein Sprachkanal in der App.
- Spielansicht neu: Leiste Karte · Aktionen · Chat · Mehr. Aktionen der Spieler nur Joker und Fang-Code (plus Nähe-Radar, wenn aktiv). Wichtiges (Fang bestätigen, ausserhalb, Gefahrenzone, Blitzjagd auf dich, Verschanzen-Frage, Fluchtpunkt, „Ich bin am Fluchtpunkt“) erscheint nur, wenn es gilt, direkt bei der Karte (auch im Vollbild). Mehr: Meldungen, Status, Verschanzen melden, Aufgeben, Alarm, Spiel steuern (Host), Spielregeln.
- Selbsterklärend: lange Erklärungen hinter ⓘ, kurze Knopf-Texte mit Zeichen. Hinweise beim ersten Spiel je Rolle direkt auf der Karte (einmalig). Helfer beim Erstellen geht jeden Bereich durch und öffnet sich beim ersten Mal von selbst, ebenso in der Lobby (Karte, Einladen, Rollen, Bereit, Start). Keine Übungsrunde, keine verkürzte Erstellung (Marvin).

## Runde 18 (2026-11-14)
- Helfer und Hinweise: kleine Karte ganz unten am Bildschirm (nicht mehr in der Mitte). Zeigt sie auf etwas weit unten (z. B. die Leiste), rückt sie nach oben.
- Hunter zeichnen auf der Karte: Stift am Kartenrand öffnet die Werkzeuge Punkt, Strich, Kreis, Fläche, Farbe, Text, Verschieben, Löschen, Alles löschen. Alle Hunter sehen es sofort und jeder kann alles ändern; Spieler und Zuschauer nie (Tabelle hunter_drawings, Migration 0028).

## Runde 19 (2026-11-14)
- „Bereit“ bleibt gesetzt, wenn der Host Rollen verteilt oder mischt (Migration 0029).
- Hinweise beim ersten Spiel erst nach dem Sicherheitshinweis und wenn das Spiel läuft.
- Zeichnen der Hunter neu: Stift unten rechts (nicht mehr bei den Kartenknöpfen). Stift an = mit dem Finger zeichnen (freihand), Punkt antippen oder Kreis aufziehen; Karte bewegen nur mit Stift aus. Lange auf eine Zeichnung drücken (immer) = Menü mit Verschieben (Finger ziehen), Farbe, Text, Löschen. Flächen entfallen.
- Im Spiel sieht niemand die Namen der anderen, nur Buchstaben (A, B …, H1, H2 …): Spielstand, Meldungen, Chat, Blitzjagd, Fangen, Ergebnis. Die Teilnehmerliste mit Namen gibt es nur in der Lobby (Migration 0030).
- Nachtrag Runde 19: Zurück (Pfeil oben und Android-Taste) geht im Spiel schrittweise: Fenster → Chat-Liste → Karte → erst dann aus dem Spiel. Chat: Eingabefeld und Senden bleiben über der Tastatur sichtbar, die Leiste unten verschwindet, solange die Tastatur offen ist. Meldungen unter „Mehr“ in einer festen Box zum Scrollen; der eigene Buchstabe steht nur noch bei der Karte. Spielregeln unten bei „Aktionen“. Sanfter Übergang beim Wechseln der Tabs. Android: Status- und Navigationsleiste in der Farbe der App (#0a0d13) mit hellen Symbolen.
- Nachtrag: Chat im Spiel neu wie WhatsApp: offener Chat über den ganzen Bildschirm (Kopf mit Zurück, Nachrichten unten, Eingabefeld mit rundem Senden-Knopf unten bzw. direkt über der Tastatur), Sprechblasen mit Absender-Buchstabe und Uhrzeit.
- Nachtrag: Zeichnen neu: Stift öffnet die Leiste ohne gewähltes Werkzeug (Karte bewegt sich). Werkzeuge an/aus durch erneutes Antippen: Zeichnen (Strich), Form (umfahren = Fläche), Punkt, Radiergummi (über Zeichnungen fahren). Ohne Werkzeug: Zeichnung halten und ziehen = verschieben, antippen = Farbe/Text/Löschen. Kreis-Werkzeug entfernt (alte Kreise bleiben sichtbar).
- Nachtrag: Zeichnen mit Zurück (↩️) und Vor (↪️) für die eigenen Schritte, solange der Stift offen ist. Chat: Senden lässt die Tastatur offen.

## Runde 20 (2026-11-14)
- Fang-Code ganz entfernt (App und Server, Migration 0031). Fangen nur noch über „Fang melden“; beim Spieler erscheint sofort ein Fenster mitten auf dem Bildschirm (über allem) mit „Ja, gefangen“ / „Nein, stimmt nicht“.
- Verschanzen ganz entfernt: keine Frage, keine Zeitzählung, keine Selbstmeldung, keine Einstellung (Migration 0031 schaltet es in allen Spielen aus, check_hideout tut nichts mehr, hideout_report gelöscht).
- Unter der Karte: „letzter Ping“ (gelber Punkt) und „GPS ±“ entfernt.

## Runde 21 (2026-11-15)
- Neue Formel für die empfohlene Fläche: 2 km² × (Ping-Abstand ÷ 4 min)^0,85 × (Anzahl Pings ÷ 5)^0,5 × Hunter^0,3 × Fortbewegung (zu Fuss 1, Velo 2, ÖV 3).
- Farben: „Du: A“ hat die Farbe der eigenen Pings; der eigene Live-Standort ist für alle rot, mit Kegel in Blickrichtung (Kompass des Handys).
- Spieler sehen die Meldungen „Ping … Standort eines Spielers“, „BLITZJAGD! … Einer von euch wird gejagt“ und „BLITZJAGD: Abfrage x von y“ nicht mehr (das Handy klingelt trotzdem). Der gejagte Spieler bekommt bei jeder Abfrage „Blitzjagd – dein Standort wurde geteilt“ (Migration 0032).
- Symbole der Gefahrenzonen lassen sich ein- und ausblenden (Zonen bleiben sichtbar). Gefahrenzonen zählen erst ab 8 m innerhalb (Puffer, Migration 0032).
- Nähe-Radar zeigt die Restzeit; über der Karte „Kleiner in …“ bis zur nächsten Verkleinerung.
- Wiederholung: Punkt alle 5 s, Geschwindigkeit langsam/mittel/schnell, Personen ein-/ausblenden, Hunter mit H1/H2, Steuerung auch im Vollbild; Ergebnis zeigt die zurückgelegte Strecke je Person.
- Schneller und sicherer: Spielstand alle 5 s, Live-Änderungen nach 0,3 s; eine Aktion kann nicht doppelt ausgelöst werden.

- Runde 21: Fällt ein normaler Ping wegen Regeneration aus, bekommen alle Hunter genau zu diesem Zeitpunkt die Meldung „Kein Ping: A – Regeneration-Joker aktiv, noch x min – kein Fehler der App.“
- Korrektur: Die Hunter sehen dabei nicht, wie lange die Regeneration noch läuft, nur dass sie gerade aktiv ist: „Kein Ping: A – Hat gerade den Regeneration-Joker – kein Fehler der App.“
- Kein Kopfgeld für Hunter mehr (Ergebnis, Hunter-Ansicht, Regel-Editor; in der Datenbank immer 0).
- Karten-Editor: Nach dem Erstellen und nach + / − zoomt die Karte nicht mehr neu ein (nur heraus, wenn das Spielfeld nicht ganz sichtbar ist), damit man die echte Grösse sieht. Massstab unten links.
- Formel v6 für die empfohlene Fläche (ersetzt die vorherige): 2 km² × (Ping-Abstand ÷ 4 min)^0,91 × (Anzahl Pings ÷ 5)^0,5 × (Hunter ÷ 2)^0,3 × Fortbewegung (zu Fuss 1, Velo 2, ÖV 3).
- Formel v7 für die empfohlene Fläche (ersetzt v6): 2 km² × Zeitfaktor × (Hunter ÷ 2)^0,3 × Fortbewegung; Zeitfaktor = (Ping-Abstand ÷ 5 min)^1,05 × (Anzahl Pings ÷ 8)^0,5, mindestens 1.
- Karten-Editor: Jede Zone (auch das Spielfeld) lässt sich verschieben: lange drücken (½ s), dann mit dem gleichen Finger ziehen.
- Karten-Editor: Beim Zeichnen eines neuen Spielfelds verschwindet das alte sofort (kommt bei „Abbrechen“ zurück). Beim Zeichnen: „↶ Punkt zurück“ und „Neu anfangen“. Neu: „Spielfeld löschen“.
- Formel v8 für die empfohlene Fläche (ersetzt v7): 1,5 km² × max(1, (Ping-Abstand ÷ 5 min)^1,14 × (Anzahl Pings ÷ 8)^0,5) × (Hunter ÷ 2)^0,3 × Fortbewegung.
- 2026-11-18 Zuschauer sehen das ganze Spiel live und können nichts tun: Live-Standorte aller Spieler und Hunter mit Tempo und Akku, Zustand, alle Pings (auch Blitzjagd), nächster Ping je Spieler, Joker (bereit, wirkend, Freischalten und Einsetzen als Meldung), Blitzjagd mit Ziel, alle Meldungen ausser Chat. Zuschauer sind immer erlaubt (in jedem Spiel), ohne Verzögerung; die Einstellungen „Zuschauer erlaubt“ und „Verzögerung“ entfallen. Reiter „Aktionen“ heisst für Zuschauer „Übersicht“.
- Hunter bekommen beim Einsetzen eines Jokers keine Meldung mehr. Sie erfahren von der Regeneration nur, wenn ihr regulärer Ping deswegen ausfällt („Kein Ping: Spieler A“).
- 2026-12-08 Spielzeit beginnt erst nach dem Vorsprung (ersetzt „alles inklusive“ aus 0022): 30 min Spielzeit + 3 min Vorsprung = 33 min insgesamt. Der Vorsprung darf beliebig lang sein (höchstens 10 h).
- 2026-12-08 Spieler sehen die Restzeit ihrer wirkenden Joker (Countdown auf der Karte und bei „Deine Joker“).
- 2026-12-08 Blickrichtung des eigenen Standorts: Lichtkegel wie bei Karten-Apps; Kompass-Erlaubnis auf dem iPhone wird beim Antippen (Loslassen) gefragt; ohne Kompass beim Gehen die GPS-Richtung.
- 2026-12-08 Zuschauer sehen zu jedem Buchstaben den echten Namen (Liste unter der Karte und in der Übersicht) Standorte: Jedes Handy sendet jede Sekunde, und alle holen den Spielstand jede Sekunde (vorher 5 s). Die Spiel-Engine wird weiterhin nur alle 15 s angestossen.
- 2026-12-08 Freunde: per Benutzername hinzufügen, die andere Person nimmt an (gegenseitige Anfrage = sofort Freunde). Neuer Reiter „Freunde“ unten.
- 2026-12-08 Einladungen: Der Host lädt in der Lobby Freunde mit einem Tippen ein („Alle einladen“ möglich). Die Einladung erscheint auf der Startseite; Annehmen = direkt im Spiel, ohne Code. Nur vor dem Start, nur Freunde.
- 2026-12-08 Nochmal spielen: „Gleich nochmal: alles gleich“ erstellt mit einem Tippen das neue Spiel mit gleichen Regeln, gleicher Karte und allen Leuten von vorher (mit ihrer Rolle, gleich „bereit“). Wer die Einstellungen zuerst ändern will, kann die gleichen Leute trotzdem übernehmen. Im Ergebnis sehen die anderen „Nächstes Spiel: zur Lobby“.
- 2026-12-12 Standort wieder alle 5 s, Zuschauer holen den Spielstand alle 2,5 s (jede Sekunde hat geruckelt, ersetzt den Eintrag vom 2026-12-08). Die Engine läuft höchstens alle 4 s pro Spiel statt bei jedem Standort jedes Handys; die Karte verschiebt Marker, statt sie neu zu bauen (Migration 0041).
- 2026-12-12 Blitzjagd mit Zeitlimit: 2 × Ping-Abstand (5 min = 10 min), vom Host änderbar. Ist die Zeit vorbei, verfallen übrige Abfragen. Empfohlene Abfragen: bis 5 min Ping-Abstand 2, bis 15 min 3, darüber 4; sie ziehen mit, solange der Host sie nicht selbst ändert.
- 2026-12-12 Formel v9 für die empfohlene Fläche (ersetzt v8): Pings pro Spieler statt Pings insgesamt: 1,5 km² × max(1, (Ping-Abstand ÷ 5 min)^1,14 × (Pings pro Spieler ÷ 4)^0,5) × (Hunter ÷ 2)^0,3 × Fortbewegung. 2 Spieler in 1 h = 1 Spieler in 30 min.
- 2026-12-12 Sicherheitshinweis: das Spiel wartet wieder auf alle (war seit Migration 0038 aus Versehen weg).
- 2026-12-12 Blickrichtung: auch auf Android (aufrecht gehalten, ohne Magnetsensor mit GPS-Abgleich beim Gehen); Lichtkegel beginnt in der Kreismitte, Buchstabe bleibt aufrecht.
- 2026-12-31 Neues Design ausserhalb des Spiels: Leiste ohne „Beitreten“ (Code auf der Startseite), Start B, Profil A, Freunde B, Gruppen mit Tabs Chat/Spiele/Mitglieder; farbige Avatare, einheitliche Listen und Status-Chips, Lobby nach Rolle sortiert. Spielansicht bleibt vorerst unverändert.
- 2026-12-31 Neues Design im Spiel: Kopfleiste mit Rolle/Zeit/SOS, Karte unverändert mit Leiste darunter (Anzeige, Fangen, Blitzjagd, Joker), Aktionen als Kacheln/Karten, Chat mit Reitern, Mehr als Meldungs-Zeitleiste plus Steuerung für den Host, Fenster als Bottom-Sheets. Nur Aussehen, keine Funktion geändert.
- 2026-12-31 Chat im Spiel wie bei WhatsApp: Hunter sehen zuerst die Chat-Liste (Bild, Name, letzte Nachricht, Zeit, ungelesen), Spieler direkt ihren Chat; Kopf mit Bild und wer mitliest, Sprechblasen mit Spitze, Tages-Trenner. Aktionen mit gleichmässigen Abständen. Keine Funktion geändert.
- 2026-12-31 Spiel erstellen: oben eine Checkliste (Name, Spielart, Anpassen, Prüfung: erledigt / noch zu tun), Vorlagen-Kacheln bleiben. Zu jedem Punkt eine Empfehlung mit „Übernehmen“ (aus Spieldauer und Spielerzahl, wie die Vorlagen), „Alle übernehmen“ für alle Schnell-Einstellungen.
- 2026-12-31 Karte zeichnen als Checkliste: alle Schritte untereinander mit Haken und Stand, der offene klappt auf, je eine Empfehlung mit Knopf; Prüfen immer unten.
- 2026-12-31 Meine Spiele: auch aktuelle (nicht laufende) Spiele löschbar; in beiden Listen zur Seite wischen zeigt „Löschen“.
- 2026-12-31 Meldungen oben im Spiel: auch nach oben wegwischen; sie bleiben kürzer (4 s, wichtige 8 s statt 7 s / 15 s).
- 2026-12-31 Fenster unten (z. B. Beitreten mit Code) rücken über die Bildschirm-Tastatur, damit man sieht, was man eintippt (iPhone legt die Tastatur sonst darüber).
- 2026-12-31 Spiel-Zeilen: Nochmal spielen und Löschen als kleine runde Knöpfe (Löschen rot getönt) statt umrandeter Knöpfe.
- 2026-12-31 Datenbank: Protokoll des Spiel-Takts (cron.job_run_details) wird stündlich aufgeräumt, nur die letzten 2 Tage bleiben (Migration 0042).
- 2026-12-31 Android-Update-Hinweis mit kurzer Anleitung in 4 Schritten (Datei öffnen, Aktualisieren, Chrome erlauben, Play Protect).
- 2026-12-31 Profil: Fehlermeldung verschwindet, sobald man Alter oder Zustimmung wählt.
- 2026-12-31 Android-App: Fehlersuche per USB (webContentsDebuggingEnabled) wieder aus.
- 2026-12-31 Spielende zeigt Name und Buchstabe („Sieger: Lea (A)“), Zahlen als „1 h 3 min · 1 Fang · 1 Blitzjagd“, ohne Preis-Kästchen. Kopfleiste: Spielname entfernt, nach dem Ende „Spiel beendet“, sonst „Fluchtpunkt noch 12:01 offen“. Hunter: „Nächster Ping um 15:57“. Joker als zwei Kacheln nebeneinander. Checkliste mit kurzen Untertiteln.
- 2026-12-31 Karte zeichnen: Warnung, dass automatische Gefahrenstellen (OpenStreetMap) nie vollständig sind und man selbst ergänzen muss.
- 2026-12-31 Für die App-Stores: Chat-Nachrichten lange drücken → melden (Grund, Bemerkung) und/oder Person blockieren (Nachrichten ausgeblendet, Freundschaft beendet, keine Anfragen mehr); Liste „Blockierte Personen“ im Profil; Meldungen nur in der Datenbank (Tabelle reports) für den Betreiber (Migration 0043).
- 2026-12-31 Eigene Seite Nutzungsbedingungen (/nutzungsbedingungen), verlinkt bei der Registrierung und im Profil. Datenschutz ergänzt (Standort im Hintergrund in der Handy-App, Blockieren/Melden, Rechte).
- 2026-12-31 Handy-App: vor der ersten Standort-Erlaubnis ein deutlicher Hinweis, wofür der Standort auch im Hintergrund gebraucht wird (Google-Play-Pflicht). Sicherheitshinweis: Karte und Gefahrenzonen können unvollständig sein.
- 2026-12-31 Grössere Tippflächen (kleine Knöpfe 44 px, SOS 44 px, Kopfknöpfe 48 px, ⓘ mit grösserer Tippfläche) und mehr Kontrast (graue Schrift #c3ccd8, hellere Ränder und Karten).
- 2026-12-31 Spiel erstellen in 4 Schritten, eine Frage pro Bildschirm: Name → Zeit (Vorlage) → „So spielt ihr“ in einfachen Sätzen (Anpassen freiwillig, aufklappbar) → „Wo spielt ihr?“ mit „Spielfeld um mich“ (setzt Spielfeld, Startpunkt, Fluchtpunkte und schlägt Gefahren vor) oder „Selbst zeichnen“. Ohne „Empfohlen“-Abzeichen.
- 2026-12-31 Spielfelder nur noch rund: kein Rechteck und keine freie Form mehr; ein Spielfeld wird verschoben und mit + / − in der Grösse geändert, Ecken ziehen geht nicht mehr. Gefahrenzonen bleiben Flächen/Linien.
- 2026-12-31: Probespiel (/probespiel): Der Computer spielt ein ganzes Spiel (2 Spieler, 3 Hunter, rundes Spielfeld) nur auf dem Handy, ohne Server. Ansicht wechselbar (Spieler A, Hunter H1, Zuschauer), anhalten, vorspulen (10×/60×/300×), Zeitleiste mit Ereignissen; bei jedem Ereignis Halt mit Erklärung je Rolle. Einstieg auf der Startseite und auf der letzten Seite der Einführung.
- 2026-12-31 Erstellen in 5 Schritten: Name → Wie viele seid ihr? (Spieler und Hunter mit − / +) → Wie viel Zeit habt ihr? (Schnellwahl 1 h bis 24 h oder frei mit − / +) → So spielt ihr → Karte. Die Vorlagen-Liste entfällt; die App stellt Pings, Blitzjagden, Joker usw. passend zu Zeit und Personen ein. Gespeicherte Varianten bleiben wählbar. Die Erstellen-Seiten sind genau bildschirmhoch und federn nicht nach.
- 2026-12-31 Notrufnummern weltweit: je nach Land (aus der Zeitzone des Handys, sonst aus der Sprache), höchstens drei Knöpfe, unbekannt 112. Gilt auch für die Notfall-Meldungen vom Server (werden auf dem Handy ersetzt).
- 2026-12-31 Vorschläge beim Erstellen (mit Marvin abgestimmt): Aufteilung nach Personen 3 = 2 Hunter + 1 Spieler, 4 = 3 + 1, 5 = 3 + 2, ab 6 halb-halb (ungerade: ein Hunter mehr). Spielzeit 30 min pro Spieler; mehr Hunter ändern die Zeit nicht, nur das Spielfeld (Formel v9).
- 2026-12-31 Joker (mit Marvin abgestimmt): jeder Spieler je 1 Nähe-Radar, Regeneration, Hunter-Standorte; über 1 h je weitere 30 min 1 Joker mehr (Reihenfolge Nähe-Radar, Regeneration, Hunter-Standorte). Frei: bis 1 h alle beim 2. Ping; sonst die ersten drei beim 1. Ping (Jagdbeginn), der 4. beim ersten Ping ab 1 h (genau 60 min zählt), der 5. ab 1 h 30 usw. Regeneration und Nähe-Radar wirken 1 Ping-Abstand, Nähe-Radar immer 250 m. Keinen Joker doppelt: wer den gleichen noch hat, bekommt den neuen nicht (Meldung); 2 Pings vorher Warnung. Kein Verbot, denselben Joker nacheinander einzusetzen (Migration 0044).
- 2026-12-31 Spiele auf der Startseite: keine Knöpfe mehr auf der Zeile; „Nochmal“ (vergangene) und „Löschen“ erscheinen nur beim Wischen nach links oder rechts.
- 2026-12-31 Helfer („?“): kleine Figur mit Sprechblase; stellt sich in eine freie Lücke neben das gezeigte Element und verdeckt nie dieses, „Weiter“-Knöpfe, Kopf- oder Fussleiste; Tipp auf die Figur macht ihn klein. Nur sichtbare Elemente werden erklärt.
- 2026-12-31 Probespiel: erster Ping beim Jagdbeginn, Joker-Text „Jeden Joker hat man höchstens einmal“.
- 2026-12-31 Helfer: neue Figur (Späher im Kapuzenpulli mit leuchtendem Visier und Antenne, Farben der App), dunkle Sprechblase mit Farbverlauf-Rand statt weiss.
- 2026-12-31 Tastatur in der Handy-App: die App wird kleiner (Capacitor Keyboard, resize native), die Seite lässt sich beim Tippen nicht mehr hoch- und runterschieben.
- 2026-12-31 Ping-Abstand (Marvin): bis 45 min Spielzeit alle 5 min, bis 1½ h alle 10, bis 3 h alle 15, bis 6 h 20, bis 12 h 30, darüber 45.
- 2026-12-31 Blitzjagden (Marvin): so viele wie Spieler (zieht beim Ändern der Spielerzahl mit). Nie zweimal hintereinander dieselbe Person bleibt.
- 2026-12-31 Fluchtpunkt (Marvin): immer an (abschaltbar); auf der Karte setzt die App beim neuen Spiel selbst 4 Kandidaten, sobald es ein Spielfeld gibt. Bis 1 h: bekannt 10 min vor Schluss, danach höchstens 30 min bis alle da sind.
- 2026-12-31 Neues Spiel, Karte (Schritt 5): Zurück-Pfeil führt zu Schritt 4 (die Karte wird vorher gespeichert); das Spiel wird dann nur aktualisiert, auch Name und Startzeit (Migration 0045 `update_game_setup`). Offene Schritte der Karte lassen sich wieder zuklappen.
- 2026-12-31 Marvin bestätigt: Spielfeld-Formel v9 bleibt wie sie ist (Spieler zählen nur über Pings pro Spieler); lange Joker-Liste bei langen Spielen bleibt; Fluchtpunkt bei Spielen bis 1 h: Bekanntgabe 10 min vor Schluss, danach höchstens 30 min zum Ankommen.
- 2026-12-31 Vergangene Spiele öffnen direkt Ergebnis und Wiederholung (keine Zwischenseite „So läuft das Spiel“); Zurück führt zur Startseite.
- 2026-12-31 Tastatur offen: auch die Hauptleiste unten verschwindet (sonst lag sie in der Handy-App über dem Eingabefeld, z. B. im Gruppenchat).
- 2026-12-31 Gruppe verlassen nur nach Bestätigen (Fenster mit „Ja, Gruppe verlassen“ / „Abbrechen“).
- 2026-12-31 Ping-Abstand kurzer Spiele (Marvin): unter 20 min alle 3 min, 20 bis unter 30 min alle 4 min, ab 30 min alle 5 min.
- 2026-12-31 Karte fertig: Knopf heisst „Karte fertig · Mitspieler einladen“ (statt „Passt so: Freunde einladen“).
- 2026-12-31 Probelauf mit Vorspulen entfernt (Marvin: bringt nichts): kein Knopf mehr in der Lobby, keine Vorspul-Knöpfe im Spiel. Server-Teil bleibt unbenutzt stehen.
- 2026-12-31 Farben (Marvin): Knöpfe, Auswahl, aktive Reiter, Fortschritt und Helfer in Orange (am 2026-12-31 durch Türkis ersetzt, siehe unten) (`--accent`, `--grad`). Rot nur für Wichtiges: SOS, Fehler, Gefahr, Live-Anzeigen, Hunter auf der Karte, Zähler für Ungelesenes.
- 2026-12-31 Helfer beim Erstellen entfernt (selbsterklärend). Das „?“ auf der Startseite (So funktioniert's) bleibt.
- 2026-12-31 Texte (Marvin): sichtbare Erklärungen kurz und nur das Nötige, Ergänzendes unter dem „i“. Sicherheits- und Datenschutztexte bleiben vollständig.
- 2026-12-31 Aufgeräumt: ungenutzte Funktionen, ungenutzte CSS-Regeln (76) und nicht mehr gebrauchte Übersetzungen entfernt.
- 2026-12-31 Spiel (Spieler und Hunter): kein Reiter „Aktionen“, keine Leiste oben, kein Zurück. Die Karte füllt den Bildschirm bis zur Leiste unten (Karte, Chat, Mehr). Auf der Karte: eigener Buchstabe, „Ende in“, „Ping in“, SOS; Blitzjagd, Fangen und Joker unten. Kein Vollbild-Knopf, kein + / −. „N“ dreht einmal nach Norden, die Karte bleibt frei drehbar.
- 2026-12-31 Knöpfe auf der Karte sind gross, umrandet und mit Schatten; reine Anzeigen sind flache dunkle Schilder ohne Rand.
- 2026-12-31 Handy-Benachrichtigungen nur, wenn die App im Hintergrund oder geschlossen ist; sonst Hinweis in der App. Antippen öffnet das Spiel, bei Chat-Nachrichten direkt den Chat. Joker-Meldung ohne „unter Aktionen“ (Migration 0046).
- 2026-12-31 Erstellen: Name ohne Erklärtext, gespeicherte Varianten schon bei Schritt 1. Schritte 2 und 3 kürzer. „So spielt ihr“ bleibt wie bisher (Sätze, Anpassen aufklappbar): Marvin fand die aufklappbaren Zeilen zu unübersichtlich.
- 2026-12-31 Karte: Checkliste ohne Nummern, ohne „x von y fertig“ und ohne „Weiter“; Pfeil zum Auf- und Zuklappen. Grüner Haken, wenn gültig (auch freiwillige Schritte), rotes Kreuz nur bei Fehler. Keine Empfehlungen. Spielfeld: nur kleiner, grösser, selbst zeichnen (ersetzt das bisherige), die Grösse erscheint beim Drücken oben auf der Karte. Startpunkt: mein Standort oder selbst antippen. Fluchtpunkte: automatisch oder selbst setzen. Gefahren: Vorschläge kommen selbst, ein Knopf „Gefahrenstellen übernehmen“, kein eigenes Zeichnen. Unten nur Fehler. Speichert jede Änderung selbst (kein Speichern-Knopf, keine Liste „Alles auf der Karte“, kein GeoJSON).
- 2026-12-31 Lobby: Freunde einladen aufklappbar; Haken „Freunde einladen“, sobald jemand beigetreten ist. „So läuft das Spiel“ zugeklappt. „Spiel starten“ direkt unter der Checkliste, darunter nur Fehler; der Handy-Check läuft selbst und erscheint nur bei Problemen.
- 2026-12-31 Farbe: Türkis statt Orange (Marvin liess Claude wählen): `--accent #22c7b8`, `--grad` #0f9e90 → #1fc2b0. Rot bleibt für SOS, Fehler, Gefahr, Live.
- 2026-12-31 Empfehlungen werden nur noch automatisch gesetzt (z. B. bei Zeit und Personenzahl); keine Hinweise „wie empfohlen“ und keine Knöpfe „übernehmen“ mehr, weder beim Erstellen noch in den Regeln.
- 2026-12-31 Spiel: Zeiten oben brechen in die nächste Zeile um (nichts ausserhalb des Bildschirms). Fenster (Blitzjagd, Joker, Fangen) enden über der Leiste unten; am Griff oben hoch- und runterziehen ändert ihre Höhe.
- 2026-12-31 Spiel: Reiter „Mehr“ heisst „Einstellungen“ (Zahnrad). Meldungen (ganzer Spielverlauf), Ton & Vibration und Spielregeln öffnen je eine eigene Seite statt aufzuklappen. Der Ersteller hat als Spieler „Aufgeben“ gleich bei Pausieren und Abbrechen.
- 2026-12-31 Spiel-Karte: alle Knöpfe unten in einer Reihe (etwas kleiner, Zeichnen-Stift gleich gross); ⌖ und N oben rechts unter SOS.
- 2026-12-31 Meldungen stark reduziert (Marvin): alle stehen weiter im Verlauf (Einstellungen → Meldungen), aber Hinweise in der App nur bei Notfall und neuer Chat-Nachricht (ausserhalb des Chats). Handy-Benachrichtigung (App im Hintergrund) nur für Nötiges: Spieler Ping/Blitzjagd (klingelt laut Regel), Fang bestätigen, Spielfeld/Gefahr, Fluchtpunkt, Jagdbeginn, Pause, Chat, Notfall; Hunter Ping, Jagdbeginn, abgelehnter Fang, Pause, Chat, Notfall; Zuschauer nur Notfall. Kein roter Punkt mehr auf Einstellungen. Spielende, Joker, Zonen usw. sieht man in der App.
- 2027-01-01 Farbe dunkler (Marvin wählte „Ozean“ aus 6 Vorschlägen): `--accent #16a2ad`, `--grad` #0a6f7a → #118b96.
- 2027-01-01 Startseite: „Schnell nochmal“ entfernt (Nochmal spielen geht über Wischen bei vergangenen Spielen). „Meine Spiele“ mit zwei klaren Reitern „Aktuell (n)“ und „Vergangen (n)“. Versionsnummer gut lesbar unten („Version 1.N“), auch in der iPhone-App (beim Bauen auf dem Mac aus der Anzahl Commits, wie in der GitHub Action).
- 2027-01-01 Ein einziger Hinweis vor dem Spiel: Sicherheitshinweis und Standort-Hinweis (Handy-App) zusammen, ein Häkchen, „Verstanden“. Nachweis für den Fall der Fälle: Tabelle safety_consents (Migration 0047) mit Zeit, Konto/E-Mail/Name, Spiel, Rolle, genauem Wortlaut (Version), Sprache, Gerät, App-Version, IP; nur für den Betreiber (RLS ohne Rechte), bleibt nach Löschen von Spiel/Konto, nach 10 Jahren gelöscht. Bisherige Bestätigungen übernommen (ohne Wortlaut). Datenschutz ergänzt.
- 2027-01-01 Erstellen, Schritt 1: „Einstellungen“ als klare Auswahl (genau eine gewählt): Neu (Standard, App stellt passend ein), die letzten 6 eigenen Spiele („Wie …“, mit Datum, Dauer, Personen) oder eigene Varianten. Übernommen werden Personen, Zeit und Regeln; bei einem früheren Spiel wahlweise Karte und gleiche Leute. Eine andere Zeit in Schritt 3 behält die übernommenen Regeln. Ersetzt das stille Übernehmen des zuletzt erstellten Spiels.
- 2027-01-01 Keine Erfolgsmeldungen beim Erstellen und im Karten-Editor (z. B. „verschoben“, „angepasst“): nur Fehler und echte Hinweise.
- 2027-01-01 Gefahren nur im Spielfeld: übernommene Vorschläge werden aufs aktuelle Spielfeld zugeschnitten; ändert sich das Spielfeld, werden alte Vorschläge verworfen und neu gesucht, und Gefahrenzonen, die hinausragen, werden sofort zugeschnitten.
- 2027-01-01 Kein Helfer (Figur mit Schritten) mehr in der Lobby und im Spiel. Hilfe nur über das „?“ auf der Startseite.
- 2027-01-01 Erstellen, Schritt 1: nur der Name. Keine Auswahl früherer Spiele oder Varianten mehr (auch kein „Als Variante speichern“). Frühere Spiele nochmal: über Vergangen → Nochmal spielen (Karte und Leute fragt die Rückfrage dort).
- 2027-01-01 Testlauf (lokale Test-Datenbank mit Spieluhr, 1 Spieler gegen 2 Hunter, 30 min, Fang und Fluchtpunkt): Pausiert der Host oder ein Notfall während der Jagd, rückt der ganze Ping-Takt nach (Migration 0048; vorher kamen danach zwei Pings zu kurz hintereinander). Kommen mehrere Meldungen gleichzeitig (z. B. Blitzjagd + Abfrage + „Standort geteilt“), zeigt das Handy nur eine Benachrichtigung. Im Spiel auch bei Fang-Frage, Notfall, Ping-Beschriftung und Zuschauer-Liste nur Buchstaben statt Namen. Eigener Punkt in der eigenen Farbe (nicht mehr Hunter-Rot). Sicherheitshinweis liegt über allem (Knöpfe der Karte verdeckten „Verstanden“).
- 2027-01-01 Karte oben höchstens 2 Zeilen: 1. Buchstabe, Ende in, Ping in, SOS · 2. Kleiner in, Joker, Blitzjagd … und rechts Zentrieren und Norden. Sicherheitshinweis liegt über allem (auch auf Android).
- 2027-01-01 Meldungen in der App: oben bündig über den Handy-Rand, fest (nicht durchsichtig), kommen herein und verschwinden nach 3–8 s je nach Länge (Notfall länger), wegwischen nach oben oder zur Seite, Chat antippen öffnet den Chat. Nicht als Hinweis: was man auf der Karte sieht (Zone kleiner, Pause/Weiter, Ping, Spielende, Warten auf Sicherheitshinweis, Fang-Frage hat eigenes Fenster). Keine technischen Meldungen mehr (Standort wird nicht gesendet, offline, warte auf GPS); nur „Standort blockiert“ bleibt.
- 2027-01-01 Chat: jede Nachricht gibt eine Meldung an alle, die mitlesen (auch Hunter-Team-Chat und wenn ein Hunter einem Spieler schreibt), nie an den Absender. Punkt am Chat-Reiter, solange Ungelesenes da ist.
- 2027-01-01 Fang melden: ohne Abstandsprüfung. Spieler sagt Ja = gefangen, Nein = kein Fang. Meldet derselbe Hunter innerhalb von 20 s nach dem Nein nochmal und der Spieler sagt wieder Nein, entscheidet der GPS-Abstand: höchstens 8 m (beide Standorte höchstens 20 s alt). Ohne Antwort entscheidet der GPS-Abstand wie bisher.
- 2027-01-01 Gefangene (und wer aufgegeben hat) sehen das Spiel bis zum Ende wie Zuschauer (alle live), ihre Rolle bleibt Spieler (für Ergebnis und Statistik). SOS bleibt für sie möglich.
- 2027-01-01 Ping pünktlich: genau zur Ping-Zeit schickt das Spieler-Handy sofort seinen Standort und stösst die Engine an, alle Apps schauen die nächsten 12 s öfter nach. Die Engine läuft nie doppelt (wer sie gerade nicht bekommt, überspringt sie) – vorher warteten die Handys aufeinander (statement timeout).
- 2027-01-01 Rückblick: keine Plus/Minus-Knöpfe mehr auf Karten (zoomen mit zwei Fingern), im Vollbild liegt die Abspiel-Steuerung unten über die ganze Breite.
- 2027-01-01 Karte vor dem Start: Mitspieler (nicht Host) sehen in der Lobby einen eigenen Knopf „Karte“ neben „So läuft das Spiel“; dort nur die Karte, ohne Einstellungen. Ändern kann sie nur der Host.
- 2027-01-01 Spielende: Der Hinweis „Fluchtpunkt bekannt, aber noch zu“ auf der Karte fällt weg (steht schon oben). Bei langer Fluchtpunkt-Zeit rutscht „Ping in“ in die 2. Zeile. Zentrieren und Norden sind dunkle Quadrate mit runden Ecken wie SOS.
- 2027-01-01 Hunter und Zuschauer blenden unter „Anzeige“ einzelne Spieler aus und ein (auch „Gefangene ausblenden“ und „Nur einen Spieler“), nur auf dem eigenen Handy.
