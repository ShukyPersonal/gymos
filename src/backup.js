import AsyncStorage from '@react-native-async-storage/async-storage';
import { profileId } from './profile';

// The owner copies this pairing code from the private Sheet once per install.
// Do not ship it in the bundle, send it in query strings or include it in logs.
export const PARTNER_WEBHOOK = 'https://example.com/apps-script';
const KEY = 'partner:backup';
export async function backupConnected() {
  return profileId() === 'primary' || !!(await AsyncStorage.getItem(KEY));
}

export async function partnerRequest(action, sessions, code) {
  if (profileId() !== 'partner') throw new Error('Wrong profile');
  const pairing = code ?? await AsyncStorage.getItem(KEY);
  const match = /^([A-Za-z0-9_-]{40,160})\.([a-f0-9]{32})$/.exec(pairing || '');
  if (!match) throw new Error('Enter the backup code from your Sheet.');
  const [, deployment, token] = match;
  const url = PARTNER_WEBHOOK + deployment + '/exec';
  const response = await fetch(url, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ token, action, sessions }),
  });
  if (!response.ok) throw new Error('Could not connect to Google Sheets.');
  const result = await response.json();
  if (result?.status !== 'ok' || result.profile !== 'partner') throw new Error('Check the backup code and try again.');
  return result;
}

export async function connectBackup(code) {
  const clean = code.trim();
  await partnerRequest('check', undefined, clean);
  await AsyncStorage.setItem(KEY, clean);
}
