// One identity per install. Keep the original profile's keys for in-place upgrades.
const KEY = 'gym_profile';
const LEGACY_KEYS = ['gym_history', 'gym_state', 'gym_synced_dates', 'gym_last_sync'];
let active = null;

export function profileId() {
  if (!active) throw new Error('Choose a profile first.');
  return active;
}

export function primarySelected() {
  return active === 'primary';
}

export function localKey(key) {
  return profileId() === 'partner' ? 'partner:' + key : key;
}

export async function chooseProfile(store, id) {
  if (!['partner', 'primary'].includes(id) || (active && active !== id)) {
    throw new Error('Invalid profile');
  }
  await store.setItem(KEY, id);
  active = id;
  return id;
}

export async function loadProfile(store) {
  const id = await store.getItem(KEY);
  if (id) {
    if (!['partner', 'primary'].includes(id)) throw new Error('Unknown profile');
    active = id;
    return id;
  }
  const keys = await store.getAllKeys();
  if (keys.some(key => key.startsWith('partner:'))) return chooseProfile(store, 'partner');
  if (keys.some(key => LEGACY_KEYS.includes(key))) return chooseProfile(store, 'primary');
  return null;
}
