import React, { useState } from 'react';
import { View, Text, StyleSheet, TextInput, TouchableOpacity, Alert, ScrollView } from 'react-native';
import { useAppStore } from '../store';
import { stellarService, WalletProvider } from '../services/StellarService';

const PROVIDERS: { id: WalletProvider; label: string }[] = [
  { id: 'freighter', label: 'Freighter' },
  { id: 'albedo', label: 'Albedo' },
  { id: 'xbull', label: 'xBull' },
  { id: 'google', label: 'Google (Social)' },
  { id: 'twitter', label: 'Twitter (Social)' },
];

export const WalletScreen: React.FC = () => {
  const { account, balance, setAccount, setBalance, network, setNetwork } = useAppStore();
  const [inputKey, setInputKey] = useState('');
  const [selectedProvider, setSelectedProvider] = useState<WalletProvider>('freighter');
  const [statusNote, setStatusNote] = useState('');

  const handleConnect = async () => {
    const trimmed = inputKey.trim();
    if (!stellarService.validatePublicKey(trimmed)) {
      Alert.alert('Invalid Key', 'Please enter a valid 56-character Stellar public key (starts with G)');
      return;
    }

    try {
      const acct = stellarService.createAccountFromKey(trimmed);
      const req = stellarService.buildWalletConnectionRequest(selectedProvider, trimmed);
      setAccount(acct);
      const bal = await stellarService.getAccountBalance(acct.publicKey);
      setBalance(bal);
      setStatusNote(`Prepared ${req.provider} connection (${req.network}). Signing stays in provider; no secrets stored.`);
      setInputKey('');
    } catch (err: any) {
      Alert.alert('Error', err?.message || 'Failed to connect wallet');
    }
  };

  const handleDisconnect = () => {
    setAccount(null);
    setBalance('0.0000000');
    setStatusNote('');
  };

  return (
    <ScrollView style={styles.container} contentContainerStyle={{ paddingBottom: 24 }}>
      <Text style={styles.title}>Stellar Wallet</Text>
      <Text style={styles.subtitle}>Unified wallet connection (Freighter / Albedo / xBull / social login) with network selection.</Text>

      <View style={styles.networkRow}>
        {(['testnet', 'public', 'futurenet'] as const).map((n) => (
          <TouchableOpacity
            key={n}
            style={[styles.networkButton, network === n && styles.networkButtonActive]}
            onPress={() => { setNetwork(n); stellarService.setNetwork(n); }}
          >
            <Text style={[styles.networkText, network === n && styles.networkTextActive]}>{n}</Text>
          </TouchableOpacity>
        ))}
      </View>

      <View style={styles.card}>
        <Text style={styles.label}>Provider</Text>
        <View style={styles.providerWrap}>
          {PROVIDERS.map((p) => (
            <TouchableOpacity
              key={p.id}
              style={[styles.providerChip, selectedProvider === p.id && styles.providerChipActive]}
              onPress={() => setSelectedProvider(p.id)}
            >
              <Text style={[styles.providerChipText, selectedProvider === p.id && styles.providerChipTextActive]}>{p.label}</Text>
            </TouchableOpacity>
          ))}
        </View>
        <Text style={styles.helperText}>Social options are represented as login providers; keys are never stored on-chain or in app storage.</Text>
      </View>

      {account ? (
        <View style={styles.connectedCard}>
          <Text style={styles.connectedLabel}>Active Account</Text>
          <Text style={styles.publicKey} numberOfLines={1} ellipsizeMode="middle">
            {account.publicKey}
          </Text>
          <Text style={styles.meta}>Provider: {selectedProvider}</Text>
          <Text style={styles.balanceText}>{balance} XLM</Text>
          {!!statusNote && <Text style={styles.note}>{statusNote}</Text>}
          <TouchableOpacity style={styles.disconnectButton} onPress={handleDisconnect}>
            <Text style={styles.disconnectButtonText}>Disconnect</Text>
          </TouchableOpacity>
        </View>
      ) : (
        <View style={styles.importCard}>
          <Text style={styles.importLabel}>Connect Stellar Public Key</Text>
          <TextInput
            style={styles.input}
            placeholder="G..."
            placeholderTextColor="#64748b"
            value={inputKey}
            onChangeText={setInputKey}
            autoCapitalize="characters"
            autoCorrect={false}
          />
          <TouchableOpacity style={styles.connectButton} onPress={handleConnect}>
            <Text style={styles.connectButtonText}>Import & Connect</Text>
          </TouchableOpacity>
          {!!statusNote && <Text style={styles.note}>{statusNote}</Text>}
        </View>
      )}

      <View style={styles.card}>
        <Text style={styles.label}>Gas abstraction (app-side)</Text>
        <Text style={styles.helperText}>
          The mobile shell forwards wallet/session actions to the web bridge; sponsored-fee / gas-abstraction configuration is enforced by contract-side wallet settings.
        </Text>
      </View>
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#0a0d1a', padding: 20 },
  title: { fontSize: 24, fontWeight: 'bold', color: '#ffffff', marginTop: 20 },
  subtitle: { color: '#94a3b8', fontSize: 13, marginTop: 6, marginBottom: 16, lineHeight: 18 },
  networkRow: { flexDirection: 'row', gap: 8, marginBottom: 16, flexWrap: 'wrap' },
  networkButton: { paddingVertical: 8, paddingHorizontal: 12, borderRadius: 999, backgroundColor: '#1e293b' },
  networkButtonActive: { backgroundColor: '#38bdf8' },
  networkText: { color: '#cbd5e1', fontSize: 12, fontWeight: '600', textTransform: 'capitalize' },
  networkTextActive: { color: '#0f172a' },
  card: { backgroundColor: '#131b2e', borderRadius: 12, padding: 16, borderWidth: 1, borderColor: '#22304d', marginBottom: 16 },
  connectedCard: { backgroundColor: '#131b2e', borderRadius: 12, padding: 20, borderWidth: 1, borderColor: '#22304d', marginBottom: 16 },
  connectedLabel: { color: '#7b91b8', fontSize: 12, fontWeight: '700', textTransform: 'uppercase' },
  publicKey: { color: '#38bdf8', fontSize: 14, fontFamily: 'monospace', marginVertical: 8 },
  meta: { color: '#cbd5e1', fontSize: 13, marginBottom: 4 },
  balanceText: { fontSize: 22, fontWeight: 'bold', color: '#ffffff', marginVertical: 12 },
  disconnectButton: { backgroundColor: '#334155', paddingVertical: 10, borderRadius: 8, alignItems: 'center', marginTop: 10 },
  disconnectButtonText: { color: '#f87171', fontWeight: '600' },
  importCard: { backgroundColor: '#131b2e', borderRadius: 12, padding: 20, borderWidth: 1, borderColor: '#22304d', marginBottom: 16 },
  importLabel: { color: '#94a3b8', fontSize: 14, marginBottom: 12 },
  label: { color: '#e2e8f0', fontSize: 14, fontWeight: '700', marginBottom: 10 },
  input: { backgroundColor: '#0a0d1a', borderWidth: 1, borderColor: '#334155', borderRadius: 8, color: '#ffffff', padding: 12, fontFamily: 'monospace', marginBottom: 16 },
  connectButton: { backgroundColor: '#3b82f6', paddingVertical: 12, borderRadius: 8, alignItems: 'center' },
  connectButtonText: { color: '#ffffff', fontWeight: 'bold', fontSize: 15 },
  providerWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  providerChip: { backgroundColor: '#1e293b', borderRadius: 999, paddingVertical: 8, paddingHorizontal: 10 },
  providerChipActive: { backgroundColor: '#0ea5e9' },
  providerChipText: { color: '#cbd5e1', fontSize: 12, fontWeight: '600' },
  providerChipTextActive: { color: '#082f49' },
  helperText: { color: '#94a3b8', fontSize: 12, marginTop: 10, lineHeight: 18 },
  note: { color: '#93c5fd', marginTop: 8, fontSize: 12, lineHeight: 18 },
});
