import { calculateAgeFromDateOfBirth, getDateOfBirthBounds, getDateOfBirthError, personalInfoLimits, CONTACT_NUMBER_INPUT_LENGTH, limitContactNumberInput } from '@mdsystem/core/validation/personal-info';
/**
 * Personal Info Step — Step 0 of the initial record form
 */

import { axiosRequest } from '../../../core';
import React, { useState, useRef, useCallback, useEffect } from 'react';
import {
  View, Text, TextInput, TouchableOpacity, Modal, FlatList,
  StyleSheet, Pressable, Keyboard, ActivityIndicator, Animated, Easing, useWindowDimensions, Platform,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colors } from '../../../context/ThemeContext';
import { DatePickerInput } from '../../../components/ui/DatePickerInput';
import type { FormData } from '../../../services/emr-service';
import { searchEmployeeCatalog, searchStudentProgram } from '../../../services/emr-service';

interface Props {
  formData: FormData;
  onUpdate: (data: Partial<FormData['personalInfo']>) => void;
  isDark: boolean;
  errors: Record<string, string>;
  isUpdate?: boolean;
  isEmployee?: boolean;
}

const STUDENT_CATEGORIES: { value: string; label: string }[] = [
  { value: 'Grade11', label: 'Grade 11' },
  { value: 'Grade12', label: 'Grade 12' },
  { value: 'Freshman', label: 'Freshman' },
  { value: 'Sophomore', label: 'Sophomore' },
  { value: 'Junior', label: 'Junior' },
  { value: 'Senior', label: 'Senior' },
  { value: 'Masteral', label: 'Masteral' },
  { value: 'Doctorate', label: 'Doctorate' },
];

const EMPLOYMENT_CATEGORIES: { value: string; label: string }[] = [
  { value: 'Teaching', label: 'Teaching' },
  { value: 'Teaching (Officer)', label: 'Teaching (Officer)' },
  { value: 'Non-Teaching', label: 'Non-Teaching' },
  { value: 'Non-Teaching (Officer)', label: 'Non-Teaching (Officer)' },
  { value: 'Other', label: 'Other' },
];

const EMPLOYMENT_STATUSES: { value: string; label: string }[] = [
  { value: 'Full time', label: 'Full time' },
  { value: 'Part time', label: 'Part time' },
  { value: 'Agency / Contractual', label: 'Agency / Contractual' },
];

const CIVIL_STATUSES = ['Single', 'Married', 'Widowed', 'Separated'];
const GENDERS = ['Male', 'Female'];

export const PersonalInfoStep: React.FC<Props> = ({ formData, onUpdate, isDark, errors, isUpdate = false, isEmployee = false }) => {
  const pi = formData.personalInfo;
  const [categoryOpen, setCategoryOpen] = useState(false);
  const [empCategoryOpen, setEmpCategoryOpen] = useState(false);
  const [empStatusOpen, setEmpStatusOpen] = useState(false);
  const { height: windowHeight } = useWindowDimensions();
  const birthdayBounds = getDateOfBirthBounds();

  useEffect(() => {
    if (!pi.birthday) {
      if (pi.age) onUpdate({ age: '' });
      return;
    }
    const age = calculateAgeFromDateOfBirth(pi.birthday);
    const computedAge = age === '' ? '' : String(age);
    if (computedAge !== (pi.age || '')) {
      onUpdate({ age: computedAge });
    }
  }, [pi.birthday, pi.age, onUpdate]);

  // Program modal search state
  type CatalogField = 'program' | 'department' | 'position';
  const [catalogField, setCatalogField] = useState<CatalogField>('program');
  const [catalogError, setCatalogError] = useState(false);
  const catalogRequest = useRef(0);
  const [sending, setSending] = useState(false);
  const [requestNotice, setRequestNotice] = useState('');
  const [requests, setRequests] = useState<Array<{kind: string; source_name: string; state: string; target_name?: string}>>([]);
  const [programOpen, setProgramOpen] = useState(false);
  const [programSearch, setProgramSearch] = useState('');
  const [programSuggestions, setProgramSuggestions] = useState<Array<{ id: string; label: string }>>([]);
  const [programSearching, setProgramSearching] = useState(false);
  const [programSearchFocused, setProgramSearchFocused] = useState(false);
  const [programKeyboardHeight, setProgramKeyboardHeight] = useState(0);
  const collapsedPanelHeight = Math.min(Math.max(windowHeight * 0.42, 300), windowHeight * 0.66);
  const expandedPanelHeight = Math.min(Math.max(windowHeight * 0.78, 470), windowHeight * 0.9);
  const programPanelHeight = useRef(new Animated.Value(collapsedPanelHeight)).current;
  const programTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (!programOpen) return;
    Animated.timing(programPanelHeight, {
      toValue: programSearchFocused ? expandedPanelHeight : collapsedPanelHeight,
      duration: 240,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: false,
    }).start();
  }, [programOpen, programSearchFocused, expandedPanelHeight, collapsedPanelHeight, programPanelHeight]);

  useEffect(() => {
    if (!programOpen) return;
    let current = true;
    axiosRequest.get('/documents/catalog-requests').then(({ data }) => {
      if (current) setRequests(data.requests || []);
    }).catch(() => { if (current) setRequestNotice('Request history unavailable.'); });
    return () => { current = false; };
  }, [programOpen]);

  async function requestMissing() {
    const current = catalogRequest.current;
    setSending(true);
    try {
      await axiosRequest.post('/documents/catalog-requests', { kind: catalogField + 's', name: programSearch.trim() });
      if (current === catalogRequest.current) setRequestNotice('Request submitted. Select the approved entry after review.');
    } catch {
      if (current === catalogRequest.current) setRequestNotice('Could not send request. Check pending requests and try again.');
    } finally { setSending(false); }
  }

  const handleProgramSearch = useCallback((value: string, field = catalogField) => {
    const request = ++catalogRequest.current;
    setProgramSearch(value);
    setRequestNotice('');
    setProgramSearching(true);
    setCatalogError(false);
    setProgramSuggestions([]);
    if (programTimerRef.current) clearTimeout(programTimerRef.current);
    if (field === 'program' && value.trim().length < 3) { setProgramSuggestions([]); setProgramSearching(false); return; }
    programTimerRef.current = setTimeout(async () => {
      setProgramSearching(true);
      try {
        const results = field === 'program'
          ? await searchStudentProgram(value.trim()) : await searchEmployeeCatalog(field, value.trim());
        if (request === catalogRequest.current) setProgramSuggestions(results);
      } catch {
        if (request === catalogRequest.current) setCatalogError(true);
      } finally {
        if (request === catalogRequest.current) setProgramSearching(false);
      }
    }, 300);
  }, [catalogField]);

  const closeProgramModal = useCallback(() => {
    catalogRequest.current += 1;
    if (programTimerRef.current) clearTimeout(programTimerRef.current);
    Keyboard.dismiss();
    setProgramKeyboardHeight(0);
    setProgramSearchFocused(false);
    setProgramOpen(false);
  }, []);

  const selectProgram = useCallback((item: { id: string; label: string } | null) => {
    onUpdate({ [catalogField]: item?.label || '', [`${catalogField}Id`]: item?.id || '' });
    closeProgramModal();
    setProgramSearch('');
    setProgramSuggestions([]);
  }, [catalogField, closeProgramModal, onUpdate]);

  const openProgramModal = useCallback((field: CatalogField) => {
    setCatalogField(field);
    // Keep keyboard closed until user explicitly focuses the search box.
    Keyboard.dismiss();
    setProgramKeyboardHeight(0);
    setProgramSearch('');
    setProgramSuggestions([]);
    setProgramSearchFocused(false);
    programPanelHeight.setValue(collapsedPanelHeight);
    setProgramOpen(true);
    handleProgramSearch('', field);
  }, [collapsedPanelHeight, handleProgramSearch, programPanelHeight]);

  useEffect(() => {
    if (Platform.OS !== 'android') return;

    const showSub = Keyboard.addListener('keyboardDidShow', (event) => {
      if (!programOpen) return;
      setProgramKeyboardHeight(event.endCoordinates?.height ?? 0);
    });
    const hideSub = Keyboard.addListener('keyboardDidHide', () => {
      setProgramKeyboardHeight(0);
    });

    return () => {
      showSub.remove();
      hideSub.remove();
    };
  }, [programOpen]);

  useEffect(() => {
    return () => {
      if (programTimerRef.current) clearTimeout(programTimerRef.current);
    };
  }, []);

  const inputStyle = [styles.input, {
    backgroundColor: isDark ? colors.neutral[700] : '#FFF',
    color: isDark ? colors.neutral[100] : colors.neutral[900],
    borderColor: isDark ? colors.neutral[600] : colors.neutral[200],
  }];
  const labelStyle = [styles.label, { color: isDark ? colors.neutral[200] : colors.secondary[900] }];

  const renderField = (
    label: string,
    field: keyof typeof pi,
    placeholder: string,
    errorKey?: string,
    opts?: { keyboardType?: TextInput['props']['keyboardType']; maxLength?: number; required?: boolean },
  ) => (
    <View style={styles.fieldGroup}>
      <Text style={labelStyle}>{label}{opts?.required === false ? '' : ' *'}</Text>
      <TextInput
        style={[...inputStyle, errors[errorKey || field] && styles.inputError]}
        value={String(pi[field] || '')}
        onChangeText={(val) => {
          if ((field === 'studentNumber' || field === 'employeeId') && (!/^[0-9]*$/.test(val) || Number(val) > 2147483647)) return;
          onUpdate({ [field]: field === 'contactNumber' ? limitContactNumberInput(val) : val });
        }}
        placeholder={placeholder}
        placeholderTextColor={isDark ? colors.neutral[500] : colors.neutral[400]}
        keyboardType={opts?.keyboardType}
        maxLength={opts?.maxLength ?? personalInfoLimits[field as keyof typeof personalInfoLimits]}
        returnKeyType="done"
      />
      {errors[errorKey || field] && <Text style={styles.errorText}>{errors[errorKey || field]}</Text>}
    </View>
  );

  const renderSelectField = (label: string, field: string, options: string[]) => (
    <View style={styles.fieldGroup}>
      <Text style={labelStyle}>{label} *</Text>
      <View style={styles.optionsRow}>
        {options.map(opt => {
          const isSelected = (pi as any)[field] === opt;
          return (
            <TouchableOpacity
              key={opt}
              onPress={() => onUpdate({ [field]: opt })}
              style={[
                styles.optionChip,
                {
                  backgroundColor: isSelected ? colors.primary[500] : isDark ? colors.neutral[700] : colors.neutral[100],
                },
              ]}
              activeOpacity={0.7}
            >
              <Text style={{
                color: isSelected ? '#FFFFFF' : isDark ? colors.neutral[300] : colors.neutral[700],
                fontSize: 13,
                fontWeight: isSelected ? '600' : '400',
              }}>
                {opt}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>
      {errors[field] && <Text style={styles.errorText}>{errors[field]}</Text>}
    </View>
  );

  const renderEmergencyContact = (index: number) => {
    const contact = pi.emergencyContacts?.[index] || { name: '', relationship: '', contactNumber: '', address: '' };
    const updateContact = (field: string, value: string) => {
      const updated = [...(pi.emergencyContacts || [])];
      updated[index] = { ...contact, [field]: value };
      onUpdate({ emergencyContacts: updated });
    };
    return (
      <View
        key={index}
        style={[
          styles.contactCard,
          {
            backgroundColor: isDark ? colors.neutral[800] : '#FFF',
            borderColor: isDark ? colors.neutral[600] : colors.neutral[200],
          },
        ]}
      >
        <Text style={[styles.contactTitle, { color: isDark ? colors.neutral[200] : colors.secondary[900] }]}>
          Emergency Contact {index + 1} *
        </Text>
        <TextInput
          style={inputStyle}
          value={contact.name}
          onChangeText={v => updateContact('name', v)}
          placeholder="Full Name"
          placeholderTextColor={isDark ? colors.neutral[500] : colors.neutral[400]}
          returnKeyType="next"
        />
        <TextInput
          style={[...inputStyle, { marginTop: 10 }]}
          value={contact.relationship}
          onChangeText={v => updateContact('relationship', v)}
          placeholder="Relationship"
          placeholderTextColor={isDark ? colors.neutral[500] : colors.neutral[400]}
          returnKeyType="next"
        />
        <TextInput
          style={[...inputStyle, { marginTop: 10 }]}
          value={contact.contactNumber}
          onChangeText={v => updateContact('contactNumber', limitContactNumberInput(v))}
          placeholder="Contact Number (e.g. 09XXXXXXXXX)"
          keyboardType="phone-pad"
          maxLength={CONTACT_NUMBER_INPUT_LENGTH}
          placeholderTextColor={isDark ? colors.neutral[500] : colors.neutral[400]}
          returnKeyType="done"
          onSubmitEditing={() => Keyboard.dismiss()}
        />
        <TextInput
          style={[...inputStyle, { marginTop: 10 }]}
          value={contact.address}
          onChangeText={v => updateContact('address', v)}
          placeholder="Address"
          placeholderTextColor={isDark ? colors.neutral[500] : colors.neutral[400]}
          returnKeyType="done"
        />
      </View>
    );
  };

  const renderCatalogField = (field: CatalogField, label: string, required: boolean) => (
    <View style={styles.fieldGroup}>
      <Text style={labelStyle}>{label}{required ? ' *' : ''}</Text>
      <TouchableOpacity accessibilityRole="button" accessibilityLabel={label}
        style={[styles.selectTrigger, {
          backgroundColor: isDark ? colors.neutral[700] : '#FFF',
          borderColor: isDark ? colors.neutral[600] : colors.neutral[200],
        }]}
        onPress={() => openProgramModal(field)}>
        <Text style={{ flex: 1, color: isDark ? colors.neutral[100] : colors.neutral[900] }}>
          {pi[field] || `Select ${label.toLowerCase()}...`}
        </Text>
        <Ionicons name="chevron-down" size={14} color={colors.neutral[500]} />
      </TouchableOpacity>
      {errors[field] && <Text style={styles.errorText}>{errors[field]}</Text>}
    </View>
  );

  return (
    <View style={styles.container}>
      {!isUpdate && (
        <>
          <Text style={[styles.sectionTitle, { color: isDark ? colors.neutral[100] : colors.secondary[900] }]}>
            Personal Information
          </Text>

          {renderField('Surname', 'surname', 'Enter surname')}
          {renderField('First Name', 'firstName', 'Enter first name')}
          {renderField('Middle Name', 'middleName', 'Enter middle name')}
          {renderField('Suffix', 'suffix', 'e.g. Jr., Sr., III', undefined, { required: false })}

          <View style={styles.fieldGroup}>
            <DatePickerInput
              label="Birthday"
              minimumDate={new Date(`${birthdayBounds.min}T00:00:00`)}
              maximumDate={new Date(`${birthdayBounds.max}T00:00:00`)}
              value={pi.birthday}
              onChange={(val) => onUpdate({ birthday: val })}
              isDark={isDark}
              required
              placeholder="Select birthday"
            />
            {(errors.birthday || getDateOfBirthError(pi.birthday)) ? (
              <Text accessibilityRole="alert" style={{ color: colors.error?.[500] || '#EF4444', fontSize: 12, marginTop: 4 }}>
                {errors.birthday || getDateOfBirthError(pi.birthday)}
              </Text>
            ) : null}
          </View>

          <View style={styles.fieldGroup}>
            <Text style={labelStyle}>Age</Text>
            <TextInput
              style={[...inputStyle, { opacity: 0.8 }]}
              value={String(pi.age || '')}
              editable={false}
              placeholder="Auto-calculated"
              placeholderTextColor={isDark ? colors.neutral[500] : colors.neutral[400]}
            />
          </View>

          {renderSelectField('Gender', 'gender', GENDERS)}
          {renderSelectField('Civil Status', 'civilStatus', CIVIL_STATUSES)}

          {renderField('Nationality', 'nationality', 'Enter nationality')}
          {renderField('Religion', 'religion', 'Enter religion')}
          {renderField('Contact Number', 'contactNumber', '09XXXXXXXXX', undefined, { keyboardType: 'phone-pad', maxLength: CONTACT_NUMBER_INPUT_LENGTH })}
          {renderField('Present Address', 'address', 'Enter present address')}
          {renderField('Province Address', 'provinceAddress', 'Enter province address')}
        </>
      )}

      <Modal visible={programOpen} transparent animationType="slide" onRequestClose={closeProgramModal}>
        <Pressable style={[styles.modalOverlay, styles.programModalOverlay]} onPress={closeProgramModal}>
          <Animated.View
            style={[
              styles.modalContent,
              styles.programModalContent,
              {
                height: programPanelHeight,
                backgroundColor: isDark ? colors.neutral[800] : '#FFF',
              },
              Platform.OS === 'android' && programKeyboardHeight > 0
                ? { transform: [{ translateY: programKeyboardHeight }] }
                : null,
            ]}
          >
            <Pressable
              style={styles.modalPanelInner}
              onPress={() => {}}
            >
              <View style={styles.modalHandleWrap}>
                <View style={[styles.modalHandle, { backgroundColor: isDark ? colors.neutral[600] : colors.neutral[300] }]} />
              </View>

              <View style={styles.modalHeader}>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.modalTitle, { color: isDark ? colors.neutral[100] : colors.secondary[900] }]}>{`Select ${catalogField}`}</Text>
                  <Text style={{ fontSize: 12, marginTop: 2, color: isDark ? colors.neutral[400] : colors.neutral[500] }}>
                    {`Search the ${catalogField} catalog`}
                  </Text>
                </View>

                {catalogField === 'position' && <TouchableOpacity onPress={() => selectProgram(null)}>
                  <Text style={{ marginRight: 16, color: colors.primary[500] }}>Clear</Text>
                </TouchableOpacity>}
                <TouchableOpacity onPress={closeProgramModal}>
                  <Text style={{ color: colors.primary[500], fontWeight: '600', fontSize: 15 }}>Done</Text>
                </TouchableOpacity>
              </View>
              <View style={[styles.modalSearchRow, { borderBottomColor: isDark ? colors.neutral[700] : colors.neutral[200] }]}>
                <Ionicons name="search" size={16} color={isDark ? colors.neutral[400] : colors.neutral[500]} />
                <TextInput
                  style={[styles.modalSearchInput, { color: isDark ? colors.neutral[100] : colors.neutral[900] }]}
                  value={programSearch}
                  onChangeText={handleProgramSearch}
                  onFocus={() => setProgramSearchFocused(true)}
                  onBlur={() => setProgramSearchFocused(false)}
                  maxLength={catalogField === 'program' ? 100 : 50} placeholder={`Search ${catalogField}...`}
                  placeholderTextColor={isDark ? colors.neutral[500] : colors.neutral[400]}
                  returnKeyType="done"
                  onSubmitEditing={() => Keyboard.dismiss()}
                />
                {programSearching && <ActivityIndicator size="small" color={colors.primary[500]} />}
              </View>

              {pi[catalogField] ? (
                <View style={{ paddingHorizontal: 14, paddingTop: 10, paddingBottom: 6 }}>
                  <Text style={{ fontSize: 12, color: isDark ? colors.neutral[400] : colors.neutral[500] }}>
                    Current selection:
                  </Text>
                  <Text style={{ fontSize: 13, fontWeight: '600', color: isDark ? colors.neutral[200] : colors.secondary[800] }} numberOfLines={1}>
                    {pi[catalogField]}
                  </Text>
                </View>
              ) : null}

              {requests.filter(r => r.kind === catalogField + 's').slice(0, 3).map((r, index) =>
                <Text key={index} numberOfLines={1} style={{ marginHorizontal: 14, color: isDark ? colors.neutral[300] : colors.neutral[700] }}>
                  {r.source_name} ({r.state}){r.target_name && ' - Select ' + r.target_name}
                </Text>)}
              {programSuggestions.length > 0 ? (
                <FlatList
                  data={programSuggestions.slice(0, 5)}
                  keyExtractor={item => item.id}
                  keyboardShouldPersistTaps="handled"
                  style={{ flex: 1 }}
                  contentContainerStyle={{ paddingBottom: 12 }}
                  renderItem={({ item }) => (
                    <TouchableOpacity
                      style={[styles.optionItem, { borderBottomColor: isDark ? colors.neutral[700] : colors.neutral[100] }]}
                      onPress={() => selectProgram(item)}
                    >
                      <Text style={{ flex: 1, fontSize: 15, color: item.id === pi[`${catalogField}Id`] ? colors.primary[500] : (isDark ? colors.neutral[200] : colors.neutral[800]), fontWeight: item.id === pi[`${catalogField}Id`] ? '600' : '400' }}>
                        {item.label}
                      </Text>
                      {item.id === pi[`${catalogField}Id`] && <Ionicons name="checkmark" size={16} color={colors.primary[500]} />}
                    </TouchableOpacity>
                  )}
                />
              ) : (
                <View style={{ paddingVertical: 32, alignItems: 'center' }}>
                  <Text style={{ fontSize: 13, color: isDark ? colors.neutral[400] : colors.neutral[500] }}>
                    {catalogField === 'program' && !programSearchFocused && programSearch.trim().length < 3
                      ? 'Tap search to start'
                      : catalogField === 'program' && programSearch.trim().length < 3
                      ? 'Type at least 3 characters to search'
                      : programSearching
                      ? 'Searching...'
                      : catalogError ? 'Search could not be loaded' : 'No matches found'}
                  </Text>
                  {requestNotice ? <Text accessibilityLiveRegion="polite" style={{ color: isDark ? colors.neutral[200] : colors.neutral[700] }}>{requestNotice}</Text> :
                    !programSearching && !catalogError && programSearch.trim().length >= (catalogField === 'program' ? 3 : 1) &&
                    <TouchableOpacity accessibilityRole="button" disabled={sending} onPress={requestMissing} style={{ padding: 14 }}>
                      <Text style={{ color: isDark ? colors.neutral[200] : colors.neutral[700], textDecorationLine: 'underline' }}>
                        {sending ? 'Sending...' : 'Request missing ' + catalogField}
                      </Text>
                    </TouchableOpacity>}
                </View>
              )}
            </Pressable>
          </Animated.View>
        </Pressable>
      </Modal>
      {isEmployee ? (
        /* ── Employee Information ── */
        <>
          <Text style={[styles.sectionTitle, { color: isDark ? colors.neutral[100] : colors.secondary[900], marginTop: isUpdate ? 0 : 24 }]}>
            Employee Information
          </Text>

          {renderField('Employee ID Number', 'employeeId', 'Enter employee ID number', undefined, { keyboardType: 'number-pad', maxLength: 10 })}
          {renderCatalogField('department', 'Department', true)}

          {/* Employment Category */}
          <View style={styles.fieldGroup}>
            <Text style={labelStyle}>Employment Category *</Text>
            <TouchableOpacity
              style={[styles.selectTrigger, {
                backgroundColor: isDark ? colors.neutral[700] : '#FFF',
                borderColor: errors.employmentCategory ? colors.error[500] : isDark ? colors.neutral[600] : colors.neutral[200],
              }]}
              onPress={() => setEmpCategoryOpen(true)}
              activeOpacity={0.7}
            >
              <Text style={{ flex: 1, fontSize: 15, color: pi.employmentCategory ? (isDark ? colors.neutral[100] : colors.neutral[900]) : (isDark ? colors.neutral[500] : colors.neutral[400]) }}>
                {EMPLOYMENT_CATEGORIES.find(c => c.value === pi.employmentCategory)?.label || pi.employmentCategory || 'Select category...'}
              </Text>
              <Ionicons name="chevron-down" size={14} color={isDark ? colors.neutral[400] : colors.neutral[500]} />
            </TouchableOpacity>
            {errors.employmentCategory && <Text style={styles.errorText}>{errors.employmentCategory}</Text>}
            <Modal visible={empCategoryOpen} transparent animationType="slide">
              <Pressable style={styles.modalOverlay} onPress={() => setEmpCategoryOpen(false)}>
                <Pressable style={[styles.modalContent, styles.categoryModalContent, { backgroundColor: isDark ? colors.neutral[800] : '#FFF' }]} onPress={() => {}}>
                  <View style={styles.modalHeader}>
                    <Text style={[styles.modalTitle, { color: isDark ? colors.neutral[100] : colors.secondary[900] }]}>Select Employment Category</Text>
                    <TouchableOpacity onPress={() => setEmpCategoryOpen(false)}>
                      <Text style={{ color: colors.primary[500], fontWeight: '600', fontSize: 15 }}>Done</Text>
                    </TouchableOpacity>
                  </View>
                  <FlatList
                    data={EMPLOYMENT_CATEGORIES}
                    keyExtractor={item => item.value}
                    renderItem={({ item }) => (
                      <TouchableOpacity
                        style={[styles.optionItem, { borderBottomColor: isDark ? colors.neutral[700] : colors.neutral[100] }]}
                        onPress={() => { onUpdate({ employmentCategory: item.value }); setEmpCategoryOpen(false); }}
                      >
                        <Text style={{ flex: 1, fontSize: 15, color: item.value === pi.employmentCategory ? colors.primary[500] : (isDark ? colors.neutral[200] : colors.neutral[800]), fontWeight: item.value === pi.employmentCategory ? '600' : '400' }}>
                          {item.label}
                        </Text>
                        {item.value === pi.employmentCategory && <Ionicons name="checkmark" size={16} color={colors.primary[500]} />}
                      </TouchableOpacity>
                    )}
                  />
                </Pressable>
              </Pressable>
            </Modal>
          </View>
          {pi.employmentCategory === 'Other' && renderField('Employment Category (Other)', 'employmentCategoryOther', 'Specify employment category')}

          {/* Employment Status */}
          <View style={styles.fieldGroup}>
            <Text style={labelStyle}>Employment Status *</Text>
            <TouchableOpacity
              style={[styles.selectTrigger, {
                backgroundColor: isDark ? colors.neutral[700] : '#FFF',
                borderColor: errors.employmentStatus ? colors.error[500] : isDark ? colors.neutral[600] : colors.neutral[200],
              }]}
              onPress={() => setEmpStatusOpen(true)}
              activeOpacity={0.7}
            >
              <Text style={{ flex: 1, fontSize: 15, color: pi.employmentStatus ? (isDark ? colors.neutral[100] : colors.neutral[900]) : (isDark ? colors.neutral[500] : colors.neutral[400]) }}>
                {EMPLOYMENT_STATUSES.find(s => s.value === pi.employmentStatus)?.label || pi.employmentStatus || 'Select status...'}
              </Text>
              <Ionicons name="chevron-down" size={14} color={isDark ? colors.neutral[400] : colors.neutral[500]} />
            </TouchableOpacity>
            {errors.employmentStatus && <Text style={styles.errorText}>{errors.employmentStatus}</Text>}
            <Modal visible={empStatusOpen} transparent animationType="slide">
              <Pressable style={styles.modalOverlay} onPress={() => setEmpStatusOpen(false)}>
                <Pressable style={[styles.modalContent, styles.categoryModalContent, { backgroundColor: isDark ? colors.neutral[800] : '#FFF' }]} onPress={() => {}}>
                  <View style={styles.modalHeader}>
                    <Text style={[styles.modalTitle, { color: isDark ? colors.neutral[100] : colors.secondary[900] }]}>Select Employment Status</Text>
                    <TouchableOpacity onPress={() => setEmpStatusOpen(false)}>
                      <Text style={{ color: colors.primary[500], fontWeight: '600', fontSize: 15 }}>Done</Text>
                    </TouchableOpacity>
                  </View>
                  <FlatList
                    data={EMPLOYMENT_STATUSES}
                    keyExtractor={item => item.value}
                    renderItem={({ item }) => (
                      <TouchableOpacity
                        style={[styles.optionItem, { borderBottomColor: isDark ? colors.neutral[700] : colors.neutral[100] }]}
                        onPress={() => { onUpdate({ employmentStatus: item.value }); setEmpStatusOpen(false); }}
                      >
                        <Text style={{ flex: 1, fontSize: 15, color: item.value === pi.employmentStatus ? colors.primary[500] : (isDark ? colors.neutral[200] : colors.neutral[800]), fontWeight: item.value === pi.employmentStatus ? '600' : '400' }}>
                          {item.label}
                        </Text>
                        {item.value === pi.employmentStatus && <Ionicons name="checkmark" size={16} color={colors.primary[500]} />}
                      </TouchableOpacity>
                    )}
                  />
                </Pressable>
              </Pressable>
            </Modal>
          </View>

          {renderCatalogField('position', 'Position', false)}
        </>
      ) : (
        /* ── School Information (Student) ── */
        <>
          <Text style={[styles.sectionTitle, { color: isDark ? colors.neutral[100] : colors.secondary[900], marginTop: isUpdate ? 0 : 24 }]}>
            School Information
          </Text>

          {renderCatalogField('program', 'Program', true)}

          {/* Student Category — dropdown select */}
          <View style={styles.fieldGroup}>
            <Text style={labelStyle}>Student Category *</Text>
            <TouchableOpacity
              style={[styles.selectTrigger, {
                backgroundColor: isDark ? colors.neutral[700] : '#FFF',
                borderColor: errors.studentCategory ? colors.error[500] : isDark ? colors.neutral[600] : colors.neutral[200],
              }]}
              onPress={() => setCategoryOpen(true)}
              activeOpacity={0.7}
            >
              <Text style={{ flex: 1, fontSize: 15, color: pi.studentCategory ? (isDark ? colors.neutral[100] : colors.neutral[900]) : (isDark ? colors.neutral[500] : colors.neutral[400]) }}>
                {STUDENT_CATEGORIES.find(c => c.value === pi.studentCategory)?.label || pi.studentCategory || 'Select category...'}
              </Text>
              <Ionicons name="chevron-down" size={14} color={isDark ? colors.neutral[400] : colors.neutral[500]} />
            </TouchableOpacity>
            {errors.studentCategory && <Text style={styles.errorText}>{errors.studentCategory}</Text>}
            <Modal visible={categoryOpen} transparent animationType="slide">
              <Pressable style={styles.modalOverlay} onPress={() => setCategoryOpen(false)}>
                <Pressable style={[styles.modalContent, styles.categoryModalContent, { backgroundColor: isDark ? colors.neutral[800] : '#FFF' }]} onPress={() => {}}>
                  <View style={styles.modalHeader}>
                    <Text style={[styles.modalTitle, { color: isDark ? colors.neutral[100] : colors.secondary[900] }]}>Select Student Category</Text>
                    <TouchableOpacity onPress={() => setCategoryOpen(false)}>
                      <Text style={{ color: colors.primary[500], fontWeight: '600', fontSize: 15 }}>Done</Text>
                    </TouchableOpacity>
                  </View>
                  <FlatList
                    data={STUDENT_CATEGORIES}
                    keyExtractor={item => item.value}
                    renderItem={({ item }) => (
                      <TouchableOpacity
                        style={[styles.optionItem, { borderBottomColor: isDark ? colors.neutral[700] : colors.neutral[100] }]}
                        onPress={() => { onUpdate({ studentCategory: item.value }); setCategoryOpen(false); }}
                      >
                        <Text style={{ flex: 1, fontSize: 15, color: item.value === pi.studentCategory ? colors.primary[500] : (isDark ? colors.neutral[200] : colors.neutral[800]), fontWeight: item.value === pi.studentCategory ? '600' : '400' }}>
                          {item.label}
                        </Text>
                        {item.value === pi.studentCategory && <Ionicons name="checkmark" size={16} color={colors.primary[500]} />}
                      </TouchableOpacity>
                    )}
                  />
                </Pressable>
              </Pressable>
            </Modal>
          </View>

          {renderField('Student Number', 'studentNumber', 'e.g. 202200001', undefined, { keyboardType: 'number-pad', maxLength: 10 })}
        </>
      )}

      <Text style={[styles.sectionTitle, { color: isDark ? colors.neutral[100] : colors.secondary[900], marginTop: 24 }]}>
        Emergency Contacts
      </Text>
      {renderEmergencyContact(0)}
      {renderEmergencyContact(1)}
    </View>
  );
};

const styles = StyleSheet.create({
  container: { padding: 16, paddingBottom: 40 },
  sectionTitle: { fontSize: 17, fontWeight: '700', marginBottom: 16 },
  fieldGroup: { marginBottom: 16 },
  label: { fontSize: 14, fontWeight: '500', marginBottom: 6 },
  input: { borderWidth: 1, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 12, fontSize: 15 },
  inputError: { borderColor: colors.error[500] },
  errorText: { color: colors.error[500], fontSize: 12, marginTop: 4 },
  optionsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  optionChip: {
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 10,
    overflow: 'hidden',
  },
  contactCard: { borderWidth: 1, borderRadius: 14, padding: 16, marginBottom: 14 },
  contactTitle: { fontSize: 15, fontWeight: '600', marginBottom: 12 },
  selectTrigger: { borderWidth: 1, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 12, flexDirection: 'row', alignItems: 'center' },
  modalOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'flex-end' },
  programModalOverlay: { paddingHorizontal: 8 },
  modalContent: {
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    overflow: 'hidden',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.18,
    shadowRadius: 12,
    elevation: 8,
  },
  categoryModalContent: { maxHeight: '60%' },
  programModalContent: {
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    marginBottom: 8,
  },
  modalPanelInner: { flex: 1 },
  modalHandleWrap: { alignItems: 'center', paddingTop: 10, paddingBottom: 4 },
  modalHandle: { width: 44, height: 5, borderRadius: 999 },
  modalHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: 'rgba(0,0,0,0.1)', gap: 8 },
  modalTitle: { fontSize: 17, fontWeight: '700' },
  optionItem: { flexDirection: 'row', alignItems: 'center', paddingVertical: 14, paddingHorizontal: 16, borderBottomWidth: 1 },
  modalSearchRow: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 14, paddingVertical: 4, borderBottomWidth: 1, gap: 8 },
  modalSearchInput: { flex: 1, fontSize: 15, paddingVertical: 10 },
});

export default PersonalInfoStep;
