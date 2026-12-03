// University versions of the Saturday Sprint (Admin → University versions).
// Universities attempt different assessments after the Sprint (a Skill Assessment, a Module Quiz, …), so each one can
// get its own version of the portal:
//   tracks       the versions, e.g. { id: 'sa', name: 'Skill Assessment' } and { id: 'mq', name: 'Module Quiz' }
//   universities which version each university gets ({ "ALARD - Pune": "sa" }); a university not listed gets the
//                full portal and the main Sprint test, exactly as before
//   units        which versions see a topic ({ "tp-forloop": ["sa"] }); a topic not listed is seen by every version
//   courses      the same for a whole course; a topic's own setting wins over its course's
// Practice follows Learn in the portal (portal-bridge.js ssPracticeFollowsLearn), so hiding a topic also hides its
// Practice questions. The Sprint test of a version is the question set of the Sprint ID "<sprint id>--<version id>"
// (Admin → Sprint questions) when it has one; otherwise that version takes the main Sprint test.
import { getSetting, setSetting } from './db.js';

const KEY = 'university_tracks';
export const DEFAULT_TRACKS = [{ id: 'sa', name: 'Skill Assessment' }, { id: 'mq', name: 'Module Quiz' }];
export const TRACK_ID = /^[a-z0-9]{1,8}$/;
export const VARIANT_SEP = '--';

export class TrackError extends Error {
  constructor(code, message, status = 400) { super(message); this.code = code; this.status = status; }
}

const clean = (s, max) => String(s == null ? '' : s).replace(/\s+/g, ' ').trim().slice(0, max);

// Checks and tidies a configuration (from the database or from the admin console). Unknown versions are dropped
// everywhere, so removing a version never leaves a university or topic pointing at it.
export function normalize(raw, { strict = false } = {}) {
  const r = raw && typeof raw === 'object' ? raw : {};
  const bad = (m) => { if (strict) throw new TrackError('BAD_TRACKS', m); };
  const tracks = [], seen = new Set();
  for (const t of Array.isArray(r.tracks) ? r.tracks : DEFAULT_TRACKS) {
    const id = String((t && t.id) || '').toLowerCase().trim(), name = clean(t && t.name, 60);
    if (!TRACK_ID.test(id)) { bad('Version ids are 1–8 lowercase letters or digits ("' + id + '").'); continue; }
    if (seen.has(id)) { bad('Two versions have the id "' + id + '".'); continue; }
    if (name.length < 2) { bad('Give the version "' + id + '" a name.'); continue; }
    seen.add(id); tracks.push({ id, name });
  }
  if (tracks.length > 12) bad('At most 12 versions.');
  const universities = {};
  for (const [u, t] of Object.entries(r.universities && typeof r.universities === 'object' ? r.universities : {})) {
    const name = clean(u, 160);
    if (!name || !t) continue;
    if (!seen.has(t)) { bad('Unknown version "' + t + '" for ' + name + '.'); continue; }
    universities[name] = t;
  }
  const lists = (obj, what) => {
    const out = {};
    for (const [id, l] of Object.entries(obj && typeof obj === 'object' ? obj : {})) {
      const key = clean(id, 80);
      if (!key || !Array.isArray(l)) continue;
      const keep = [...new Set(l.map(String))].filter((t) => { if (!seen.has(t)) { bad('Unknown version "' + t + '" for ' + what + ' ' + key + '.'); return false; } return true; });
      if (keep.length) out[key] = keep;
    }
    return out;
  };
  return { tracks, universities, units: lists(r.units, 'topic'), courses: lists(r.courses, 'course') };
}

export async function getTracks() { return normalize(await getSetting(KEY, null)); }
export async function saveTracks(raw) {
  const cfg = normalize(raw, { strict: true });
  await setSetting(KEY, cfg);
  return cfg;
}

// The Version ID ticks of one course or topic, set where the content is added (Admin → Courses & topics).
// list undefined = leave as it is; [] = every version. Returns the saved list.
export async function setContentVersions(kind, id, list) {
  if (list === undefined || list === null) return undefined;
  if (!['units', 'courses'].includes(kind)) throw new TrackError('BAD_KIND', 'Unknown content kind.');
  if (!Array.isArray(list)) throw new TrackError('BAD_TRACKS', 'Version IDs must be a list.');
  const cfg = await getTracks(), key = String(id || '');
  const keep = [...new Set(list.map(String))];
  for (const t of keep) if (!cfg.tracks.some((x) => x.id === t)) throw new TrackError('BAD_TRACKS', 'Unknown Version ID "' + t + '".');
  if (keep.length) cfg[kind][key] = keep; else delete cfg[kind][key];
  await saveTracks(cfg);
  return keep;
}
// Version IDs stored on a Practice question: only the versions that still exist; [] = every version.
export const cleanVersions = (cfg, list) => (Array.isArray(list) ? [...new Set(list.map(String))].filter((t) => cfg.tracks.some((x) => x.id === t)) : []);
export const visibleTo = (list, track) => !track || !Array.isArray(list) || !list.length || list.includes(track);

// True when at least one university has a version: otherwise everyone gets the full portal and nothing is looked up.
export const tracksInUse = (cfg) => Object.keys(cfg.universities).length > 0;
export const trackOf = (cfg, university) => (university && cfg.universities[university]) || '';
export const trackName = (cfg, id) => ((cfg.tracks.find((t) => t.id === id) || {}).name) || '';

// Who sees a topic: its own list, else its course's list, else everyone. Without a version a student sees everything.
export function unitVisible(cfg, unit, track) {
  if (!track || !unit) return true;
  const l = cfg.units[unit.id] || cfg.courses[unit.course];
  return !l || !l.length || l.includes(track);
}
export const filterUnits = (cfg, units, track) => (track ? (units || []).filter((u) => unitVisible(cfg, u, track)) : units || []);

// Sprint IDs of the versions of one Sprint: "<base>--<track>".
export const variantId = (base, track) => base + VARIANT_SEP + track;
export const sprintIdsOf = (base, cfg) => [base].concat(cfg.tracks.map((t) => variantId(base, t.id)));
export const isVersionOf = (id, base) => id === base || String(id).startsWith(base + VARIANT_SEP);

// The version an admin previews the portal as (Admin → University versions → Preview the portal as). '' = everything.
export const previewTrack = async (adminId) => (await getSetting('preview_track:' + adminId, '')) || '';
export async function setPreviewTrack(adminId, track) {
  const cfg = await getTracks();
  if (track && !cfg.tracks.some((t) => t.id === track)) throw new TrackError('BAD_TRACK', 'Unknown version.');
  await setSetting('preview_track:' + adminId, track || null);
}
