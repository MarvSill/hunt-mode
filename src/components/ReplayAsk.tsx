import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { createGame } from '../lib/games';
import { replayWithPeople } from '../lib/friends';
import { db, errorText } from '../lib/supabase';
import { parseConfig } from '../shared/config';
import { t } from '../i18n';

/**
 * "Nochmal spielen":
 * - Direkt: gleiche Regeln, gleiche Karte und alle Leute von vorher sind sofort wieder dabei (mit ihrer Rolle). Ein Tippen, dann Lobby.
 * - Sonst: Einstellungen ansehen und anpassen, Karte übernehmen oder neu zeichnen; die Leute auf Wunsch auch.
 */
export default function ReplayAsk({ gameId, name, onClose }: { gameId: string; name: string; onClose: () => void }) {
  const navigate = useNavigate();
  const [people, setPeople] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const go = (map: boolean) => navigate(`/neu?von=${gameId}&karte=${map ? 1 : 0}&leute=${people ? 1 : 0}`);

  async function direct() {
    setBusy(true);
    setError(null);
    try {
      const { data, error: e1 } = await db().from('games').select('name,preset_id,config_json,group_id').eq('id', gameId).single();
      if (e1) throw e1;
      const old = data as { name: string; preset_id: string | null; config_json: unknown; group_id: string | null };
      const cfg = parseConfig(old.config_json);
      cfg.game.timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || cfg.game.timezone;
      const game = await createGame(old.name, old.preset_id ?? 'eigenes', cfg, null);
      if (old.group_id) await db().rpc('set_game_group', { p_game_id: game.id, p_group_id: old.group_id });
      const { error: e2 } = await db().rpc('copy_map', { p_from: gameId, p_to: game.id });
      if (e2) throw e2;
      await replayWithPeople(gameId, game.id);
      navigate(`/spiel/${game.id}`);
    } catch (err) {
      setError(errorText(err));
      setBusy(false);
    }
  }

  return (
    <div className="overlay" role="dialog" aria-label={t('Nochmal spielen')} onClick={onClose}>
      <div className="card stack" style={{ maxWidth: 420, width: '100%', background: 'var(--surface)' }} onClick={(e) => e.stopPropagation()}>
        <strong style={{ fontSize: 20 }}>🔁 {t('„{0}“ nochmal spielen', { 0: name })}</strong>
        <button type="button" className="primary block big" disabled={busy} onClick={direct}>
          {busy ? t('Erstelle …') : t('Gleich nochmal: alles gleich')}
        </button>
        <span className="small muted">{t('Gleiche Regeln, gleiche Karte, und alle von vorher sind sofort wieder dabei (mit ihrer Rolle). Du kommst direkt in die Lobby und kannst starten.')}</span>
        {error && <div className="notice error small">{error}</div>}
        <hr style={{ border: 0, borderTop: '1px solid var(--border)', width: '100%', margin: '4px 0' }} />
        <span className="small">{t('Oder zuerst etwas ändern:')}</span>
        <label className="check">
          <input type="checkbox" checked={people} onChange={(e) => setPeople(e.target.checked)} />
          <span>{t('Gleiche Leute direkt dabei')}</span>
        </label>
        <button type="button" className="block" disabled={busy} onClick={() => go(true)}>{t('Einstellungen anpassen, gleiche Karte')}</button>
        <button type="button" className="block" disabled={busy} onClick={() => go(false)}>{t('Einstellungen anpassen, Karte neu zeichnen')}</button>
        <button type="button" className="ghost block" onClick={onClose}>{t('Abbrechen')}</button>
      </div>
    </div>
  );
}
