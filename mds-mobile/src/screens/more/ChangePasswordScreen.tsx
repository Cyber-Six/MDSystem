import React from 'react';
import { ScrollView } from 'react-native';
import SecuritySettingsCard from '../../components/settings/SecuritySettingsCard';

export function ChangePasswordScreen() {
  return (
    <ScrollView contentContainerStyle={{ padding: 16 }}>
      <SecuritySettingsCard />
    </ScrollView>
  );
}

export default ChangePasswordScreen;
