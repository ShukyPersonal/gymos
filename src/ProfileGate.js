import React, { useEffect, useRef, useState } from 'react';
import { View, Text, TextInput, TouchableOpacity, StyleSheet, ActivityIndicator, Alert, ScrollView } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { loadProfile, chooseProfile } from './profile';
import { connectBackup } from './backup';
import { log } from './logger';

function Button({ label, onPress, secondary }) {
  return <TouchableOpacity accessibilityRole="button" accessibilityLabel={label} onPress={onPress}
    style={[styles.button, secondary && styles.secondary]}>
    <Text style={[styles.label, secondary && styles.blue]}>{label}</Text>
  </TouchableOpacity>;
}

export function BackupSetup({ onDone }) {
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  async function connect() {
    setBusy(true);
    try {
      await connectBackup(code);
      onDone();
    } catch (_) {
      Alert.alert('Could not connect', 'Check your connection and the code from your Sheet.');
      setBusy(false);
    }
  }
  return <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.page}>
    <Text style={styles.title}>Back up workouts</Text>
    <Text style={styles.hint}>In Partner’s Google Sheet, open the Gymos menu and choose “Show backup code”. Paste it here once.</Text>
    <TextInput value={code} onChangeText={setCode} style={styles.field} secureTextEntry
      autoCorrect={false} autoCapitalize="none" placeholder="Backup code" accessibilityLabel="Backup code" />
    {busy ? <ActivityIndicator /> : <>
      <Button label="Connect Google Sheet" onPress={connect} />
      <Button label="Keep on this phone for now" secondary onPress={onDone} />
    </>}
  </ScrollView>;
}

export default function ProfileGate({ children }) {
  const [id, setId] = useState();
  const [choice, setChoice] = useState(null);
  const [setup, setSetup] = useState(false);
  const saving = useRef(false);
  async function read() {
    setId(undefined);
    try {
      const saved = await loadProfile(AsyncStorage);
      if (!saved) log('profile', 'waiting for profile selection');
      setId(saved);
    } catch (_) { setId('error'); }
  }
  useEffect(() => { read(); }, []);
  async function confirm() {
    if (saving.current) return;
    saving.current = true;
    try {
      await chooseProfile(AsyncStorage, choice);
      setSetup(choice === 'partner');
      setId(choice);
    } catch (_) { setId('error'); }
    finally { saving.current = false; }
  }
  if (setup) return <BackupSetup onDone={() => setSetup(false)} />;
  if (id === 'error') return <View style={styles.page}>
    <Text style={styles.hint}>Could not load the profile on this phone.</Text>
    <Button label="Try again" onPress={read} />
  </View>;
  if (id === undefined) return <View style={styles.page}><ActivityIndicator /></View>;
  if (id) return children(id);
  return <View style={styles.page}>
    <Text style={styles.brand}>GYMOS</Text>
    <Text style={styles.title}>Who’s training?</Text>
    <Text style={styles.hint}>This phone will remember your program and workout history.</Text>
    {choice ? <>
      <Button label={choice === 'partner' ? 'Continue as Partner' : 'Continue as Profile 1'} onPress={confirm} />
      <Button secondary label="Go back" onPress={() => setChoice(null)} />
    </> : <>
      <Button label="Profile 1" onPress={() => setChoice('primary')} />
      <Button label="Partner" onPress={() => setChoice('partner')} />
    </>}
  </View>;
}

const styles = StyleSheet.create({
  page: { flexGrow: 1, justifyContent: 'center', padding: 32, backgroundColor: '#FAFAFA' },
  brand: { color: '#1967B2', textAlign: 'center', fontSize: 15, fontWeight: '800', letterSpacing: 3, marginBottom: 16 },
  title: { color: '#1A1A1A', fontSize: 30, fontWeight: '800', textAlign: 'center' },
  hint: { fontSize: 16, textAlign: 'center', color: '#505864', lineHeight: 23, marginVertical: 22 },
  button: { backgroundColor: '#1967B2', borderRadius: 16, padding: 17, marginVertical: 6 },
  secondary: { backgroundColor: '#EAF2FC' },
  label: { fontSize: 17, fontWeight: '700', textAlign: 'center', color: '#FFF' },
  blue: { color: '#1967B2' },
  field: { padding: 16, borderWidth: 1, borderColor: '#CCD5DF', marginBottom: 16, borderRadius: 12 },
});
