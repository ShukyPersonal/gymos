import React from 'react';
import { View, Text, TextInput, TouchableOpacity, StyleSheet } from 'react-native';

export default function PlusMinusInput({ value, onChange, step = 1, placeholder, compact = false }) {
  function adjust(delta) {
    const current = parseFloat(value) || 0;
    const next = Math.max(0, parseFloat((current + delta).toFixed(1)));
    onChange(String(next));
  }

  return (
    <View style={[styles.row, compact && styles.rowCompact]}>
      <TouchableOpacity style={[styles.btn, compact && styles.controlCompact]} onPress={() => adjust(-step)}>
        <Text style={styles.btnText}>−</Text>
      </TouchableOpacity>
      <TextInput
        style={[styles.input, compact && styles.inputCompact]}
        keyboardType="decimal-pad"
        value={value}
        onChangeText={onChange}
        placeholder={placeholder}
        returnKeyType="done"
      />
      <TouchableOpacity style={[styles.btn, compact && styles.controlCompact]} onPress={() => adjust(step)}>
        <Text style={styles.btnText}>+</Text>
      </TouchableOpacity>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 6, marginVertical: 8, minWidth: 0 },
  btn: {
    width: 38, height: 56,
    borderRadius: 10, borderWidth: 1.5, borderColor: '#E8E8E8',
    alignItems: 'center', justifyContent: 'center',
    backgroundColor: '#fff',
  },
  btnText: { fontSize: 20, fontWeight: '600', color: '#1A1A1A', lineHeight: 24 },
  input: {
    flex: 1, height: 56, minWidth: 0,
    borderWidth: 1.5, borderColor: '#E8E8E8', borderRadius: 10,
    fontSize: 28, fontWeight: '700', color: '#1A1A1A',
    textAlign: 'center', backgroundColor: '#FAFAFA',
    includeFontPadding: false,
    paddingHorizontal: 0,
  },
  rowCompact: { marginVertical: 5 },
  controlCompact: { height: 46 },
  inputCompact: { height: 46, fontSize: 26 },
});
