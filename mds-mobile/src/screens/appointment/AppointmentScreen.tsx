import Engagement from './Engagement';
import ClinicTicket from './ClinicTicket';
import { getFileSizeError } from '@mdsystem/core/validation/file-upload';
import { formatMediaUploadLimit, useMediaUploadLimit } from '../../hooks/useMediaUploadLimit';
import { axiosRequest } from '../../core';
/**
 * Appointment Screen - Multi-step booking wizard
 * Mirrors mds-patient appointment module
 */

import React, { useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  TextInput,
  ScrollView,
  RefreshControl,
  TouchableOpacity,
  ActivityIndicator,
  StyleSheet,
  Alert,
  Modal,
  Image,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useNavigation } from '@react-navigation/native';
import * as DocumentPicker from 'expo-document-picker';
import * as ImagePicker from 'expo-image-picker';
import { Ionicons } from '@expo/vector-icons';
import { useTheme, colors } from '../../context/ThemeContext';
import { useRecordStatus } from '../../context/RecordStatusContext';
import { toggleAppDrawer } from '../../navigation/drawer-utils';
import { TopBar } from '../../components/layout/TopBar';
import {
  STATUS,
  SESSION,
  MAX_ACTIVE_APPOINTMENTS,
  getPatientAppointments,
  listOpenAppointments,
  listRequirements,
  listCustomDates,
  getScheduleAvailability,
  getMonthAvailability,
  submitAppointment,
  cancelAppointment,
  stageFile,
  unstageFile,
} from '../../services/appointment-service';

const STEP_LABELS = ['Type', 'Date', 'Details', 'Review'];

const BACKEND_ALLOWED_REQUIREMENT_MIME_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'application/pdf',
  'video/mp4',
  'video/quicktime',
];

const FILE_REQUIREMENT_MIME_TYPES = [
  'application/pdf',
  'video/mp4',
  'video/quicktime',
];

const IMAGE_FILE_EXTENSIONS = new Set(['jpg', 'jpeg', 'png', 'webp']);
const VIDEO_FILE_EXTENSIONS = new Set(['mp4', 'mov']);

type UploadedRequirement = {
  scheduleRequirementId: string;
  filename: string;
  localUri: string;
  fileName: string;
  mimeType: string;
};

const getFileExtension = (name?: string) => {
  if (!name) return '';
  const parts = name.split('.');
  return parts.length > 1 ? parts.pop()!.toLowerCase() : '';
};

const resolveUploadedRequirementKind = (file: UploadedRequirement): 'image' | 'video' | 'pdf' | 'file' => {
  const mime = (file.mimeType || '').toLowerCase();
  if (mime.startsWith('image/')) return 'image';
  if (mime.startsWith('video/')) return 'video';
  if (mime === 'application/pdf') return 'pdf';

  const extension = getFileExtension(file.fileName);
  if (IMAGE_FILE_EXTENSIONS.has(extension)) return 'image';
  if (VIDEO_FILE_EXTENSIONS.has(extension)) return 'video';
  if (extension === 'pdf') return 'pdf';

  return 'file';
};

const mapUploadErrorMessage = (err: any) => {
  const backendError = err?.response?.data?.error;
  if (backendError === 'INVALID_FILE_TYPE') {
    return 'Unsupported file type. Allowed: JPG, PNG, WEBP, PDF, MP4, MOV.';
  }
  if (backendError === 'MAX_FILES_STAGING_EXCEEDED') {
    return 'You have uploaded too many files in staging. Please wait and try again.';
  }
  return err?.response?.data?.message || err?.message || 'Failed to upload file. Please try again.';
};

// ── Helpers ──────────────────────────────────────────────────────────────────

const localDateStr = (d = new Date()) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];
const DAY_LABELS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];

const statusColor = (status: string) => {
  const map: Record<string, { bg: string; text: string }> = {
    Pending: { bg: colors.primary[100], text: colors.primary[800] },
    Scheduled: { bg: colors.accent[100], text: colors.accent[600] },
    InProgress: { bg: colors.accent[100], text: colors.accent[700] },
    Completed: { bg: colors.success[100], text: colors.success[600] },
    Rejected: { bg: colors.error[100], text: colors.error[600] },
  };
  return map[status] || { bg: colors.neutral[200], text: colors.neutral[700] };
};

// ── Sub-components ───────────────────────────────────────────────────────────

const StepIndicator: React.FC<{ step: number; isDark: boolean }> = ({
  step,
  isDark,
}) => (
  <View style={styles.stepperRow}>
    {STEP_LABELS.map((label, i) => {
      const stepNumber = i + 1;
      const done = i < step;
      const active = i === step;

      return (
      <React.Fragment key={label}>
        <View style={styles.stepItem}>
          <View
            style={[
              styles.stepCircle,
              done
                ? { backgroundColor: colors.primary[500] }
                : active
                ? { backgroundColor: colors.primary[500] }
                : {
                    backgroundColor: isDark
                      ? colors.secondary[600]
                      : colors.neutral[200],
                  },
            ]}
          >
            {done ? (
              <Ionicons name="checkmark" size={14} color={colors.secondary[900]} />
            ) : (
              <Text
                style={[
                  styles.stepNumber,
                  {
                    color:
                      active
                        ? colors.secondary[900]
                        : isDark
                        ? colors.secondary[400]
                        : colors.neutral[500],
                  },
                ]}
              >
                {stepNumber}
              </Text>
            )}
          </View>
          <Text
            style={[
              styles.stepLabel,
              {
                color:
                  active
                    ? isDark
                      ? colors.primary[300]
                      : colors.primary[600]
                    : done
                    ? isDark
                      ? colors.secondary[400]
                      : colors.secondary[500]
                    : isDark
                    ? colors.secondary[500]
                    : colors.neutral[400],
              },
            ]}
          >
            {label}
          </Text>
        </View>
        {i < STEP_LABELS.length - 1 && (
          <View
            style={[
              styles.stepLine,
              {
                backgroundColor:
                  done ? colors.primary[500] : isDark ? colors.secondary[600] : colors.neutral[200],
              },
            ]}
          />
        )}
      </React.Fragment>
      );
    })}
  </View>
);

// ── Main Component ───────────────────────────────────────────────────────────

export const AppointmentScreen: React.FC = () => {
  const fileSizeMB = useMediaUploadLimit(axiosRequest);
  const uploadLimit = formatMediaUploadLimit(fileSizeMB);
  const { isDark } = useTheme();
  const navigation = useNavigation<any>();
  const { recordStatus, isRecordLoading } = useRecordStatus();
  const shouldSkipAppointmentRequests = isRecordLoading
    || !recordStatus
    || (recordStatus.credentialStatus == null && recordStatus.status == null)
    || Boolean(recordStatus.needsInitialRecord)
    || recordStatus?.credentialStatus === 'Inactive'
    || recordStatus?.credentialStatus === 'Unverified';

  const [activeAppointments, setActiveAppointments] = useState<any[]>([]);
  const atLimit = activeAppointments.length >= MAX_ACTIVE_APPOINTMENTS;
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState('');

  // Wizard state
  const [step, setStep] = useState(0);
  const [schedulers, setSchedulers] = useState<any[]>([]);
  const [selectedScheduler, setSelectedScheduler] = useState<any>(null);

  // Step 1 - date/session
  const [customDates, setCustomDates] = useState<any[]>([]);
  const [selectedDate, setSelectedDate] = useState('');
  const [availability, setAvailability] = useState<any>(null);
  const [selectedSession, setSelectedSession] = useState('');
  const [loadingAvailability, setLoadingAvailability] = useState(false);
  const [monthAvailability, setMonthAvailability] = useState<Record<string, any>>({});

  // Step 2 - requirements
  const [requirements, setRequirements] = useState<any[]>([]);
  const [uploadedRequirements, setUploadedRequirements] = useState<UploadedRequirement[]>([]);
  const [pickingForReq, setPickingForReq] = useState<string | null>(null);
  const [purpose, setPurpose] = useState('');
  const [showPurposeRequiredError, setShowPurposeRequiredError] = useState(false);

  // Submission
  const [submitting, setSubmitting] = useState(false);
  const [cancelling, setCancelling] = useState(false);

  // Rejection
  const [rejectionRecord, setRejectionRecord] = useState<any>(null);

  // Cancel modal
  const [cancelSlotId, setCancelSlotId] = useState<string | null>(null);

  // Lightbox for local requirement image previews
  const [lightboxUri, setLightboxUri] = useState<string | null>(null);

  // Calendar state
  const now = new Date();
  const today = localDateStr();
  const maxDate = (() => {
    const d = new Date();
    d.setDate(d.getDate() + 7);
    return localDateStr(d);
  })();
  const [viewYear, setViewYear] = useState(now.getFullYear());
  const [viewMonth, setViewMonth] = useState(now.getMonth());

  const currentYear = now.getFullYear();
  const currentMonth = now.getMonth();
  const maxDateObj = new Date(maxDate + 'T00:00:00');
  const maxMonth = maxDateObj.getMonth();
  const maxYear = maxDateObj.getFullYear();
  const spansNextMonth = maxYear > currentYear || maxMonth > currentMonth;
  const canGoPrev = viewYear > currentYear || viewMonth > currentMonth;
  const canGoNext = spansNextMonth && (viewYear < maxYear || viewMonth < maxMonth);

  // ── Load status ────────────────────────────────────────────────────────────

  const loadStatus = useCallback(async () => {
    if (shouldSkipAppointmentRequests) {
      setActiveAppointments([]);
      setSchedulers([]);
      setRequirements([]);
      setRejectionRecord(null);
      setError(null);
      setLoading(false);
      return;
    }

    setLoading(true);
    setError(null);
    try {
      const { active, latest } = await getPatientAppointments();
      setActiveAppointments(active);
      setRejectionRecord(latest?.status === STATUS.REJECTED || latest?.status === STATUS.EXPIRED ? latest : null);
      if (active.length < MAX_ACTIVE_APPOINTMENTS) {
        setSchedulers(await listOpenAppointments());
      }
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [shouldSkipAppointmentRequests]);

  useEffect(() => {
    loadStatus();
  }, [loadStatus]);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await loadStatus();
    setRefreshing(false);
  }, [loadStatus]);

  // ── Handlers ───────────────────────────────────────────────────────────────

  const handleSelectScheduler = async (scheduler: any) => {
    setSelectedScheduler(scheduler);
    setSelectedDate('');
    setSelectedSession('');
    setAvailability(null);
    setMonthAvailability({});
    setShowPurposeRequiredError(false);
    setViewYear(currentYear);
    setViewMonth(currentMonth);
    // Clear any previously staged requirement files when changing scheduler
    for (const r of uploadedRequirements) {
      unstageFile(r.filename).catch(() => {});
    }
    setUploadedRequirements([]);
    setPurpose('');

    if (scheduler.containsCustomDates) {
      try {
        const dates = await listCustomDates(scheduler.id);
        setCustomDates(dates);
      } catch {
        setCustomDates([]);
      }
    } else {
      setCustomDates([]);
    }
    setStep(1);
  };

  const handleMonthChange = useCallback(async (startDate: string, endDate: string) => {
    if (!selectedScheduler?.id) return;
    try {
      const data = await getMonthAvailability(selectedScheduler.id, startDate, endDate);
      const lookup: Record<string, any> = {};
      for (const entry of data || []) {
        let dateStr;
        const s = String(entry.scheduledDate || '');
        if (!s) continue;
        if (!s.includes('T') && !s.endsWith('Z')) {
          dateStr = s;
        } else {
          const d = new Date(s);
          dateStr = isNaN(d.getTime())
            ? s.split('T')[0]
            : `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
        }
        lookup[dateStr] = entry;
      }
      setMonthAvailability(lookup);
    } catch {
      setMonthAvailability({});
    }
  }, [selectedScheduler?.id]);

  useEffect(() => {
    if (!selectedScheduler?.id) return;
    const startDate = `${viewYear}-${String(viewMonth + 1).padStart(2, '0')}-01`;
    const endDate = `${viewYear}-${String(viewMonth + 1).padStart(2, '0')}-${String(new Date(viewYear, viewMonth + 1, 0).getDate()).padStart(2, '0')}`;
    handleMonthChange(startDate, endDate);
  }, [selectedScheduler?.id, viewYear, viewMonth, handleMonthChange]);

  const handleDateChange = async (dateStr: string) => {
    setSelectedDate(dateStr);
    setSelectedSession('');
    setAvailability(null);
    if (!dateStr || !selectedScheduler?.id) return;

    setLoadingAvailability(true);
    try {
      const avail = await getScheduleAvailability(selectedScheduler.id, dateStr);
      setAvailability(avail);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoadingAvailability(false);
    }
  };

  const refreshRequirements = async () => {
    const pageSize = 50;
    const next: Array<{ id: string; label: string; isDigital: boolean; notes?: string }> = [];
    for (let offset = 0; ; offset += pageSize) {
      const page = await listRequirements(selectedScheduler.id, offset, pageSize);
      next.push(...page);
      if (page.length < pageSize) break;
    }
    const digitalIds = new Set(next.filter((req) => req.isDigital).map((req) => req.id));
    const retained = uploadedRequirements.filter((upload) => {
      if (digitalIds.has(upload.scheduleRequirementId)) return true;
      unstageFile(upload.filename).catch(() => {});
      return false;
    });
    setRequirements(next);
    setUploadedRequirements(retained);
    return { requirements: next, uploads: retained };
  };

  const handleAdvanceToRequirements = async () => {
    try {
      const current = await refreshRequirements();
      setStep(current.requirements.length === 0 ? 3 : 2);
    } catch (err: any) {
      setError(err.message);
    }
  };

  const handleSubmit = async () => {
    const purposeRequired = selectedScheduler?.purposeRequired ?? false;
    const normalizedPurpose = purpose.trim();

    if (purposeRequired && !normalizedPurpose) {
      setShowPurposeRequiredError(true);
      setError('Purpose / reason for visit is required for this appointment type.');
      return;
    }

    setShowPurposeRequiredError(false);
    setSubmitting(true);
    setError(null);
    try {
      const current = await refreshRequirements();
      const uploadedIds = new Set(current.uploads.map((upload) => upload.scheduleRequirementId));
      if (current.requirements.some((req) => req.isDigital && !uploadedIds.has(req.id))) {
        setError('The document requirements changed. Upload the missing documents before submitting.');
        setStep(2);
        return;
      }
      const reqs = current.uploads.map((r) => ({
        scheduleRequirementId: r.scheduleRequirementId,
        filename: r.filename,
      }));
      await submitAppointment(
        selectedScheduler.id,
        selectedDate,
        selectedSession,
        reqs,
        purposeRequired ? normalizedPurpose : '',
        purposeRequired
      );
      setSuccessMessage('Your appointment has been submitted successfully!');
      setUploadedRequirements([]);
      setPurpose('');
      setShowPurposeRequiredError(false);
      await loadStatus();
      setStep(0);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  const handlePurposeChange = (value: string) => {
    setPurpose(value);
    if (showPurposeRequiredError && value.trim()) {
      setShowPurposeRequiredError(false);
    }
  };

  const stageRequirementAsset = async (
    reqId: string,
    asset: { uri: string; name?: string | null; mimeType?: string | null },
  ) => {
    const name = asset.name || asset.uri.split('/').pop() || `requirement-${Date.now()}`;
    const type = asset.mimeType || 'application/octet-stream';

    setPickingForReq(reqId);
    try {
      const existing = uploadedRequirements.find((r) => r.scheduleRequirementId === reqId);
      const stagedFileId = await stageFile(asset.uri, name, type);

      setUploadedRequirements((prev) => [
        ...prev.filter((r) => r.scheduleRequirementId !== reqId),
        {
          scheduleRequirementId: reqId,
          filename: stagedFileId,
          localUri: asset.uri,
          fileName: name,
          mimeType: type,
        },
      ]);
      if (existing) unstageFile(existing.filename).catch(() => {});
    } catch (err: any) {
      setError(mapUploadErrorMessage(err));
    } finally {
      setPickingForReq(null);
    }
  };

  const handlePickRequirementImage = async (reqId: string) => {
    const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (status !== 'granted') {
      setError('Permission to access your photo library is required.');
      return;
    }

    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ImagePicker.MediaTypeOptions.Images,
      quality: 0.9,
      allowsEditing: false,
    });

    if (result.canceled || !result.assets?.length) {
      return;
    }

    const imageAsset = result.assets[0];
    const sizeError = getFileSizeError({ size: imageAsset.fileSize }, fileSizeMB);
    if (sizeError) {
      setError(sizeError);
      return;
    }
    await stageRequirementAsset(reqId, {
      uri: imageAsset.uri,
      name: imageAsset.fileName || imageAsset.uri.split('/').pop(),
      mimeType: imageAsset.mimeType || 'image/jpeg',
    });
  };

  const handlePickRequirementFile = async (reqId: string) => {
    const result = await DocumentPicker.getDocumentAsync({
      multiple: false,
      copyToCacheDirectory: true,
      type: FILE_REQUIREMENT_MIME_TYPES,
    });

    if (result.canceled || !result.assets?.length) {
      return;
    }

    const fileAsset = result.assets[0];
    const sizeError = getFileSizeError(fileAsset, fileSizeMB);
    if (sizeError) {
      setError(sizeError);
      return;
    }
    await stageRequirementAsset(reqId, {
      uri: fileAsset.uri,
      name: fileAsset.name || fileAsset.uri.split('/').pop(),
      mimeType: fileAsset.mimeType || 'application/octet-stream',
    });
  };

  const handlePickRequirement = (reqId: string) => {
    Alert.alert(
      'Upload Requirement',
      'Choose what you want to upload.',
      [
        {
          text: 'Upload Image',
          onPress: () => {
            void handlePickRequirementImage(reqId);
          },
        },
        {
          text: 'Upload File',
          onPress: () => {
            void handlePickRequirementFile(reqId);
          },
        },
        {
          text: 'Cancel',
          style: 'cancel',
        },
      ],
      { cancelable: true },
    );
  };

  const handleRemoveRequirement = async (reqId: string) => {
    const existing = uploadedRequirements.find((r) => r.scheduleRequirementId === reqId);
    if (existing) {
      unstageFile(existing.filename).catch(() => {});
      setUploadedRequirements((prev) => prev.filter((r) => r.scheduleRequirementId !== reqId));
    }
  };

  const handleCancel = async () => {
    if (!cancelSlotId) return;
    setCancelling(true);
    setError(null);
    try {
      await cancelAppointment(cancelSlotId);
      setSuccessMessage('Appointment cancelled.');
      setCancelSlotId(null);
      await loadStatus();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setCancelling(false);
    }
  };

  // ── Calendar helpers ───────────────────────────────────────────────────────

  const isScheduleMatch = (dateStr: string) => {
    if (!selectedScheduler) return false;

    // Check for Exclude custom date first — blocks even regular schedule days
    const toLocal = (s: string) => {
      if (!s) return '';
      if (!s.includes('T') && !s.endsWith('Z')) return s;
      const d = new Date(s);
      if (isNaN(d.getTime())) return s.split('T')[0];
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    };
    const customEntry = customDates.find((cd: any) => {
      if (typeof cd === 'string') return cd === dateStr || cd?.split('T')[0] === dateStr;
      return cd?.scheduledDate && toLocal(String(cd.scheduledDate)) === dateStr;
    });
    const cdType = typeof customEntry === 'object' ? customEntry?.type : undefined;
    if (cdType === 'Exclude') return false;

    const d = new Date(dateStr + 'T00:00:00');
    const dayName = d.toLocaleDateString('en-US', { weekday: 'long' });
    if (selectedScheduler.schedulePerWeek?.includes(dayName)) return true;

    // Include custom date opens the day
    if (customEntry) return true;
    return false;
  };

  const isDateAllowed = (dateStr: string) => {
    if (dateStr < today || dateStr > maxDate) return false;
    return isScheduleMatch(dateStr);
  };

  const getDayStatus = (dateStr: string): 'available' | 'partial' | 'full' | 'unavailable' => {
    if (!isDateAllowed(dateStr)) return 'unavailable';

    const apiData = monthAvailability[dateStr];
    if (!apiData) return 'available';

    const totalAllowed = (apiData.morningAllowed || 0) + (apiData.afternoonAllowed || 0);
    if (totalAllowed === 0) return 'unavailable';

    const totalBooked =
      (apiData.morningRegistered || 0) +
      (apiData.morningPending || 0) +
      (apiData.afternoonRegistered || 0) +
      (apiData.afternoonPending || 0);

    if (totalBooked >= totalAllowed) return 'full';
    if (totalBooked / totalAllowed >= 0.7) return 'partial';
    return 'available';
  };

  const fmtDate = (y: number, m: number, d: number) =>
    `${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;

  const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
  const firstDayOfWeek = new Date(viewYear, viewMonth, 1).getDay();

  const calendarCells: Array<{ day: number; dateStr?: string; isOtherMonth: boolean }> = [];
  const prevMonthDays = new Date(viewYear, viewMonth, 0).getDate();
  for (let i = firstDayOfWeek - 1; i >= 0; i--)
    calendarCells.push({ day: prevMonthDays - i, isOtherMonth: true });
  for (let d = 1; d <= daysInMonth; d++)
    calendarCells.push({ day: d, isOtherMonth: false, dateStr: fmtDate(viewYear, viewMonth, d) });
  const remaining = 42 - calendarCells.length;
  for (let i = 1; i <= remaining; i++)
    calendarCells.push({ day: i, isOtherMonth: true });

  // Session slots
  const morningRemaining = availability
    ? availability.morningAllowed - availability.morningRegistered - availability.morningPending
    : 0;
  const afternoonRemaining = availability
    ? availability.afternoonAllowed - availability.afternoonRegistered - availability.afternoonPending
    : 0;

  // All digital requirements must be uploaded before proceeding
  const allDigitalUploaded =
    requirements.filter((r) => r.isDigital).length === 0 ||
    requirements
      .filter((r) => r.isDigital)
      .every((r) => uploadedRequirements.some((u) => u.scheduleRequirementId === r.id));

  const purposeRequired = selectedScheduler?.purposeRequired ?? false;
  const trimmedPurpose = purpose.trim();
  const selectedDayStatus = selectedDate ? getDayStatus(selectedDate) : 'unavailable';

  const visibleSchedulers = schedulers.filter((scheduler) => {
    const sourceName = String(scheduler?.label || scheduler?.name || '').toLowerCase();
    if (process.env.NODE_ENV === 'production' && /test|placeholder|scghedfa/i.test(sourceName)) {
      return false;
    }
    return true;
  });

  const handleTopBarPress = () => {
    if (step > 0) {
      if (step === 3 && requirements.length === 0) {
        setShowPurposeRequiredError(false);
        setStep(1);
        return;
      }

      setShowPurposeRequiredError(false);
      setStep((prev) => Math.max(prev - 1, 0));
      return;
    }

    toggleAppDrawer(navigation);
  };

  // ── Render ─────────────────────────────────────────────────────────────────

  if (loading && !refreshing) {
    return (
      <SafeAreaView
        style={[styles.container, { backgroundColor: isDark ? colors.neutral[900] : colors.neutral[50] }]}
        edges={['top', 'left', 'right']}
      >
        <View style={styles.loadingContainer}>
          <ActivityIndicator size="large" color={colors.primary[500]} />
          <Text style={[styles.loadingText, { color: isDark ? colors.neutral[400] : colors.neutral[600] }]}>
            Loading appointments...
          </Text>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView
      style={[styles.container, { backgroundColor: isDark ? colors.neutral[900] : colors.neutral[50] }]}
      edges={['top', 'left', 'right']}
    >
      <TopBar
        title="Appointments"
        showBack={step > 0}
        onBack={handleTopBarPress}
        onMenuPress={handleTopBarPress}
      />

      <ScrollView
        style={styles.scrollView}
        contentContainerStyle={styles.scrollContent}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            colors={[colors.primary[500]]}
            tintColor={colors.primary[500]}
            progressBackgroundColor={colors.secondary[900]}
          />
        }
      >
        <ClinicTicket />
        <Engagement />
        {/* Error */}
        {error && (
          <View style={[styles.alertBox, { backgroundColor: isDark ? 'rgba(239,68,68,0.15)' : colors.error[50], borderColor: colors.error[400] }]}>
            <Text style={{ color: colors.error[500], flex: 1 }}>{error}</Text>
            <TouchableOpacity onPress={() => setError(null)}>
              <Ionicons name="close" size={18} color={colors.error[500]} />
            </TouchableOpacity>
          </View>
        )}

        {/* Success */}
        {successMessage !== '' && (
          <View style={[styles.alertBox, { backgroundColor: isDark ? 'rgba(34,197,94,0.15)' : colors.success[50], borderColor: colors.success[400] }]}>
            <Text style={{ color: colors.success[500], flex: 1 }}>{successMessage}</Text>
            <TouchableOpacity onPress={() => setSuccessMessage('')}>
              <Ionicons name="close" size={18} color={colors.success[500]} />
            </TouchableOpacity>
          </View>
        )}

        {/* ── Active Appointment ──────────────────────────────────────────── */}
        {activeAppointments.map((appointment) => (
          <View key={appointment.id} style={[styles.card, { backgroundColor: isDark ? colors.neutral[800] : '#FFFFFF' }]}>
            <Text style={[styles.cardTitle, { color: isDark ? colors.neutral[100] : colors.secondary[900] }]}>
              {appointment.schedulerLabel || 'Active Appointment'}
            </Text>
            <View style={styles.statusRow}>
              <Text style={[styles.statusLabel, { color: isDark ? colors.neutral[400] : colors.neutral[600] }]}>Status:</Text>
              <View style={[styles.statusBadge, { backgroundColor: statusColor(appointment.status).bg }]}>
                <Text style={[styles.statusText, { color: statusColor(appointment.status).text }]}>{appointment.status === 'InProgress' ? 'Checked in' : appointment.status}</Text>
              </View>
            </View>
            <Text style={[styles.cardBody, { color: isDark ? colors.neutral[400] : colors.neutral[600] }]}>
              {[appointment.scheduledDate?.slice(0, 10), appointment.session].filter(Boolean).join(' \u00b7 ')}
            </Text>
            {(appointment.status === 'Pending' || appointment.status === 'Scheduled') && <TouchableOpacity
              style={[styles.dangerButton, { opacity: cancelling ? 0.5 : 1 }]}
              onPress={() => setCancelSlotId(appointment.id)}
              disabled={cancelling}
            >
              <Text style={styles.dangerButtonText}>
                {cancelling ? 'Cancelling...' : 'Cancel Appointment'}
              </Text>
            </TouchableOpacity>}
          </View>
        ))}
        {atLimit ? (
          <Text style={{ color: isDark ? colors.neutral[400] : colors.neutral[600] }}>
            You have reached the limit of {MAX_ACTIVE_APPOINTMENTS} active appointments.
          </Text>
        ) : rejectionRecord ? (
          /* ── Rejection / Expired Notice ────────────────────────────── */
          <View style={[styles.card, { backgroundColor: isDark ? colors.neutral[800] : '#FFFFFF' }]}>
            <View style={styles.rejectionHeader}>
              <View style={[styles.rejectionIcon, { backgroundColor: isDark ? 'rgba(239,68,68,0.2)' : colors.error[50] }]}>
                <Ionicons name="close" size={20} color={colors.error[500]} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={[styles.cardTitle, { color: isDark ? colors.neutral[100] : colors.secondary[900] }]}>
                  {rejectionRecord.status === STATUS.EXPIRED ? 'Appointment Expired' : 'Appointment Rejected'}
                </Text>
                <Text style={[styles.cardBody, { color: isDark ? colors.neutral[400] : colors.neutral[600], marginTop: 4 }]}>
                  {rejectionRecord.status === STATUS.EXPIRED
                    ? 'Your previous appointment has expired.'
                    : 'Your previous appointment request was not approved.'}
                </Text>
              </View>
            </View>
            {rejectionRecord?.notes && (
              <View style={[styles.reasonBox, { backgroundColor: isDark ? 'rgba(239,68,68,0.15)' : colors.error[50], borderColor: colors.error[300] }]}>
                <Text style={{ color: colors.error[600], fontSize: 11, fontWeight: '600', marginBottom: 4 }}>REASON</Text>
                <Text style={{ color: colors.error[700], fontSize: 14 }}>{rejectionRecord.notes}</Text>
              </View>
            )}
            <TouchableOpacity
              style={[styles.primaryButton]}
              onPress={() => {
                setRejectionRecord(null);
              }}
            >
              <Text style={styles.primaryButtonText}>OK, Book New Appointment</Text>
            </TouchableOpacity>
          </View>
        ) : (
          <>
            {/* ── Booking Wizard ────────────────────────────────────────── */}
            <StepIndicator step={step} isDark={isDark} />

            {/* Step 0: Scheduler Picker */}
            {step === 0 && (
              <View style={[styles.card, { backgroundColor: isDark ? colors.neutral[800] : '#FFFFFF' }]}>
                <Text style={[styles.cardTitle, { color: isDark ? colors.neutral[100] : colors.secondary[900] }]}>
                  Select Appointment Type
                </Text>
                {visibleSchedulers.length === 0 ? (
                  <View style={[styles.emptyState, { backgroundColor: isDark ? colors.neutral[700] : colors.neutral[50] }]}>
                    <Ionicons name="calendar" size={36} color={isDark ? colors.neutral[400] : colors.neutral[500]} style={styles.emptyIcon} />
                    <Text style={[styles.emptyText, { color: isDark ? colors.neutral[400] : colors.neutral[500] }]}>
                      No appointment types are currently available.
                    </Text>
                  </View>
                ) : (
                  visibleSchedulers.map((s) => (
                    <TouchableOpacity
                      key={s.id}
                      style={[
                        styles.schedulerCard,
                        {
                          backgroundColor: isDark ? colors.neutral[700] : colors.neutral[50],
                          borderColor: isDark ? colors.neutral[600] : colors.neutral[200],
                        },
                      ]}
                      onPress={() => handleSelectScheduler(s)}
                      activeOpacity={0.7}
                    >
                      <Text style={[styles.schedulerLabel, { color: isDark ? colors.neutral[100] : colors.secondary[900] }]}>
                        {s.label}
                      </Text>
                      <Text style={[styles.schedulerLocation, { color: isDark ? colors.neutral[400] : colors.neutral[500] }]}>
                        {s.location}
                      </Text>
                      {s.schedulePerWeek && (
                        <View style={styles.dayPills}>
                          {s.schedulePerWeek.map((day: string) => (
                            <View key={day} style={[styles.dayPill, { backgroundColor: isDark ? 'rgba(241,197,38,0.15)' : colors.primary[50] }]}>
                              <Text style={[styles.dayPillText, { color: isDark ? colors.primary[300] : colors.primary[700] }]}>
                                {day.slice(0, 3)}
                              </Text>
                            </View>
                          ))}
                        </View>
                      )}
                      <View style={styles.slotInfo}>
                        <Text style={[styles.slotText, { color: isDark ? colors.neutral[400] : colors.neutral[500] }]}>
                          AM: {s.morningAllowed} slots | PM: {s.afternoonAllowed} slots
                        </Text>
                      </View>
                      {s.notes && (
                        <Text style={[styles.schedulerNotes, { color: isDark ? colors.neutral[500] : colors.neutral[400] }]}>
                          {s.notes}
                        </Text>
                      )}
                    </TouchableOpacity>
                  ))
                )}
              </View>
            )}

            {/* Step 1: Date & Session */}
            {step === 1 && selectedScheduler && (
              <View style={[styles.card, { backgroundColor: isDark ? colors.neutral[800] : '#FFFFFF' }]}>
                <Text style={[styles.cardTitle, { color: isDark ? colors.neutral[100] : colors.secondary[900] }]}>
                  Select Date & Session
                </Text>
                <Text style={[styles.schedulerSub, { color: isDark ? colors.neutral[400] : colors.neutral[500] }]}>
                  {selectedScheduler.label} — {selectedScheduler.location}
                </Text>

                {/* Calendar */}
                <View style={[styles.calendar, { borderColor: isDark ? colors.neutral[700] : colors.neutral[200] }]}>
                  <View style={[styles.calendarHeader, { borderBottomColor: isDark ? colors.neutral[700] : colors.neutral[200] }]}>
                    <TouchableOpacity
                      onPress={() => {
                        if (!canGoPrev) return;
                        if (viewMonth === 0) { setViewYear(viewYear - 1); setViewMonth(11); }
                        else setViewMonth(viewMonth - 1);
                      }}
                      disabled={!canGoPrev}
                    >
                      <Text style={[styles.calendarNav, { color: isDark ? colors.neutral[300] : colors.neutral[600] }]}>‹</Text>
                    </TouchableOpacity>
                    <Text style={[styles.calendarTitle, { color: isDark ? colors.neutral[100] : colors.secondary[900] }]}>
                      {MONTH_NAMES[viewMonth]} {viewYear}
                    </Text>
                    <TouchableOpacity
                      onPress={() => {
                        if (!canGoNext) return;
                        if (viewMonth === 11) { setViewYear(viewYear + 1); setViewMonth(0); }
                        else setViewMonth(viewMonth + 1);
                      }}
                      disabled={!canGoNext}
                    >
                      <Text style={[styles.calendarNav, { color: isDark ? colors.neutral[300] : colors.neutral[600] }]}>›</Text>
                    </TouchableOpacity>
                  </View>

                  {/* Day headers */}
                  <View style={styles.calendarDayHeaders}>
                    {DAY_LABELS.map((d, i) => (
                      <View key={i} style={styles.calendarDayHeaderCell}>
                        <Text style={[styles.calendarDayHeaderText, { color: isDark ? colors.neutral[400] : colors.neutral[500] }]}>{d}</Text>
                      </View>
                    ))}
                  </View>

                  {/* Calendar grid */}
                  <View style={styles.calendarGrid}>
                    {calendarCells.map((cell, idx) => {
                      const dayStatus = !cell.isOtherMonth && cell.dateStr
                        ? getDayStatus(cell.dateStr)
                        : 'unavailable';
                      const isClickable = dayStatus === 'available' || dayStatus === 'partial';
                      const isSelected = cell.dateStr === selectedDate;
                      const isToday = cell.dateStr === today;

                      return (
                        <TouchableOpacity
                          key={idx}
                          style={[
                            styles.calendarCell,
                            isSelected && { backgroundColor: isDark ? 'rgba(241,197,38,0.2)' : colors.primary[50] },
                            dayStatus === 'available' && !isSelected && { backgroundColor: isDark ? 'rgba(34,197,94,0.1)' : colors.success[50] },
                            dayStatus === 'partial' && !isSelected && { backgroundColor: isDark ? 'rgba(245,158,11,0.12)' : '#FEF3C7' },
                            dayStatus === 'full' && !isSelected && { backgroundColor: isDark ? 'rgba(239,68,68,0.12)' : '#FEE2E2' },
                          ]}
                          disabled={!isClickable}
                          onPress={() => cell.dateStr && isClickable && handleDateChange(cell.dateStr)}
                        >
                          <Text
                            style={[
                              styles.calendarDayText,
                              cell.isOtherMonth && { color: isDark ? colors.neutral[700] : colors.neutral[300] },
                              !cell.isOtherMonth && dayStatus === 'unavailable' && { color: isDark ? colors.neutral[600] : colors.neutral[300] },
                              dayStatus === 'available' && { color: isDark ? colors.success[300] : colors.success[700] },
                              dayStatus === 'partial' && { color: isDark ? '#FBBF24' : '#B45309' },
                              dayStatus === 'full' && { color: isDark ? '#FCA5A5' : colors.error[600] },
                              isSelected && { color: isDark ? colors.primary[300] : colors.primary[700], fontWeight: 'bold' },
                              isToday && !isSelected && { color: colors.primary[500], fontWeight: 'bold' },
                            ]}
                          >
                            {cell.day}
                          </Text>
                          {dayStatus === 'available' && !isSelected && (
                            <View style={[styles.availableDot, { backgroundColor: colors.success[500] }]} />
                          )}
                          {dayStatus === 'partial' && !isSelected && (
                            <View style={[styles.availableDot, { backgroundColor: '#F59E0B' }]} />
                          )}
                          {dayStatus === 'full' && !isSelected && (
                            <View style={[styles.availableDot, { backgroundColor: colors.error[500] }]} />
                          )}
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                </View>

                {/* Loading availability */}
                {loadingAvailability && (
                  <View style={styles.loadingRow}>
                    <ActivityIndicator size="small" color={colors.primary[500]} />
                    <Text style={[styles.loadingSmallText, { color: isDark ? colors.neutral[400] : colors.neutral[500] }]}>
                      Checking availability...
                    </Text>
                  </View>
                )}

                {/* Session picker */}
                {availability && selectedDate && selectedDayStatus !== 'unavailable' && selectedDayStatus !== 'full' && (
                  <View style={styles.sessionSection}>
                    <Text style={[styles.sessionTitle, { color: isDark ? colors.neutral[300] : colors.neutral[700] }]}>
                      Select session for{' '}
                      <Text style={{ fontWeight: 'bold', color: isDark ? colors.neutral[100] : colors.secondary[900] }}>
                        {selectedDate}
                      </Text>
                    </Text>
                    <View style={styles.sessionRow}>
                      {/* Morning */}
                      <TouchableOpacity
                        style={[
                          styles.sessionCard,
                          {
                            borderColor:
                              selectedSession === SESSION.MORNING
                                ? colors.primary[500]
                                : isDark
                                ? colors.neutral[700]
                                : colors.neutral[200],
                            backgroundColor:
                              selectedSession === SESSION.MORNING
                                ? isDark
                                  ? 'rgba(241,197,38,0.1)'
                                  : colors.primary[50]
                                : 'transparent',
                            opacity: morningRemaining <= 0 ? 0.5 : 1,
                          },
                        ]}
                        disabled={morningRemaining <= 0}
                        onPress={() => setSelectedSession(SESSION.MORNING)}
                      >
                        <Text style={[styles.sessionName, { color: isDark ? colors.neutral[100] : colors.secondary[900] }]}>Morning</Text>
                        <Text style={[styles.sessionTime, { color: isDark ? colors.neutral[400] : colors.neutral[500] }]}>7:30 AM – 11:30 AM</Text>
                        <Text style={{ color: morningRemaining <= 0 ? colors.error[500] : colors.success[500], fontSize: 13, marginTop: 4 }}>
                          {morningRemaining <= 0 ? 'Full' : `${morningRemaining} slot${morningRemaining !== 1 ? 's' : ''}`}
                        </Text>
                      </TouchableOpacity>

                      {/* Afternoon */}
                      <TouchableOpacity
                        style={[
                          styles.sessionCard,
                          {
                            borderColor:
                              selectedSession === SESSION.AFTERNOON
                                ? colors.primary[500]
                                : isDark
                                ? colors.neutral[700]
                                : colors.neutral[200],
                            backgroundColor:
                              selectedSession === SESSION.AFTERNOON
                                ? isDark
                                  ? 'rgba(241,197,38,0.1)'
                                  : colors.primary[50]
                                : 'transparent',
                            opacity: afternoonRemaining <= 0 ? 0.5 : 1,
                          },
                        ]}
                        disabled={afternoonRemaining <= 0}
                        onPress={() => setSelectedSession(SESSION.AFTERNOON)}
                      >
                        <Text style={[styles.sessionName, { color: isDark ? colors.neutral[100] : colors.secondary[900] }]}>Afternoon</Text>
                        <Text style={[styles.sessionTime, { color: isDark ? colors.neutral[400] : colors.neutral[500] }]}>1:00 PM – 4:00 PM</Text>
                        <Text style={{ color: afternoonRemaining <= 0 ? colors.error[500] : colors.success[500], fontSize: 13, marginTop: 4 }}>
                          {afternoonRemaining <= 0 ? 'Full' : `${afternoonRemaining} slot${afternoonRemaining !== 1 ? 's' : ''}`}
                        </Text>
                      </TouchableOpacity>
                    </View>
                  </View>
                )}

                {/* Navigation */}
                <View style={styles.navRow}>
                  <TouchableOpacity style={[styles.backButton, { backgroundColor: isDark ? colors.neutral[700] : colors.neutral[100] }]} onPress={() => setStep(0)}>
                    <Text style={[styles.backButtonText, { color: isDark ? colors.neutral[200] : colors.secondary[700] }]}>‹ Back</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[styles.primaryButton, { opacity: !selectedDate || !selectedSession || selectedDayStatus === 'full' ? 0.5 : 1 }]}
                    disabled={!selectedDate || !selectedSession || selectedDayStatus === 'full'}
                    onPress={handleAdvanceToRequirements}
                  >
                    <Text style={styles.primaryButtonText}>Next ›</Text>
                  </TouchableOpacity>
                </View>
              </View>
            )}

            {/* Step 2: Requirements (skip if none) */}
            {step === 2 && (
              <View style={[styles.card, { backgroundColor: isDark ? colors.neutral[800] : '#FFFFFF' }]}>
                <Text style={[styles.cardTitle, { color: isDark ? colors.neutral[100] : colors.secondary[900] }]}>
                  Upload Requirements
                </Text>
                <Text style={[styles.cardBody, { color: isDark ? colors.neutral[400] : colors.neutral[500] }]}>
                  Please upload all required documents before submitting.
                </Text>
                {requirements.map((req) => {
                  const uploaded = uploadedRequirements.find(
                    (r) => r.scheduleRequirementId === req.id,
                  );
                  const uploadedKind = uploaded ? resolveUploadedRequirementKind(uploaded) : null;
                  const canPreviewImage = uploadedKind === 'image';
                  const isPickingThis = pickingForReq === req.id;
                  return (
                    <View
                      key={req.id}
                      style={[styles.reqItem, { borderColor: isDark ? colors.neutral[700] : colors.neutral[200] }]}
                    >
                      <Text style={[styles.reqLabel, { color: isDark ? colors.neutral[100] : colors.secondary[900] }]}>
                        {req.label}
                      </Text>
                      {req.notes ? (
                        <Text style={[styles.reqNotes, { color: isDark ? colors.neutral[400] : colors.neutral[500] }]}>
                          {req.notes}
                        </Text>
                      ) : null}

                      {req.isDigital ? (
                        uploaded ? (
                          <View style={styles.reqThumbWrap}>
                            {canPreviewImage ? (
                              <TouchableOpacity
                                onPress={() => setLightboxUri(uploaded.localUri)}
                                activeOpacity={0.85}
                              >
                                <Image
                                  source={{ uri: uploaded.localUri }}
                                  style={styles.reqThumb}
                                  resizeMode="cover"
                                />
                              </TouchableOpacity>
                            ) : (
                              <View
                                style={[
                                  styles.reqFilePreview,
                                  {
                                    borderColor: isDark ? colors.neutral[700] : colors.neutral[200],
                                    backgroundColor: isDark ? colors.neutral[700] : colors.neutral[50],
                                  },
                                ]}
                              >
                                <Ionicons
                                  name={
                                    uploadedKind === 'pdf'
                                      ? 'document-text'
                                      : uploadedKind === 'video'
                                        ? 'videocam'
                                        : 'document'
                                  }
                                  size={20}
                                  color={isDark ? colors.primary[300] : colors.primary[700]}
                                />
                                <View style={{ flex: 1 }}>
                                  <Text
                                    style={[styles.reqFileName, { color: isDark ? colors.neutral[100] : colors.secondary[900] }]}
                                    numberOfLines={1}
                                  >
                                    {uploaded.fileName || 'Selected file'}
                                  </Text>
                                  <Text style={[styles.reqFileMeta, { color: isDark ? colors.neutral[400] : colors.neutral[500] }]}>
                                    {uploaded.mimeType || 'Attached file'}
                                  </Text>
                                </View>
                              </View>
                            )}
                            <View style={styles.reqThumbActions}>
                              {canPreviewImage && (
                                <TouchableOpacity
                                  style={[styles.reqActionBtn, {
                                    backgroundColor: isDark ? colors.neutral[600] : colors.neutral[100],
                                  }]}
                                  onPress={() => setLightboxUri(uploaded.localUri)}
                                >
                                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                                    <Ionicons name="eye" size={13} color={isDark ? colors.neutral[200] : colors.secondary[800]} />
                                    <Text style={{ fontSize: 13, color: isDark ? colors.neutral[200] : colors.secondary[800] }}>
                                      View
                                    </Text>
                                  </View>
                                </TouchableOpacity>
                              )}
                              <TouchableOpacity
                                style={[styles.reqActionBtn, {
                                  backgroundColor: isDark ? 'rgba(239,68,68,0.15)' : colors.error[50],
                                }]}
                                onPress={() => handleRemoveRequirement(req.id)}
                                disabled={pickingForReq !== null}
                              >
                                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                                  <Ionicons name="close" size={13} color={colors.error[600]} />
                                  <Text style={{ fontSize: 13, color: colors.error[600] }}>Remove</Text>
                                </View>
                              </TouchableOpacity>
                              <TouchableOpacity
                                style={[styles.reqActionBtn, {
                                  backgroundColor: isDark ? 'rgba(241,197,38,0.12)' : colors.primary[50],
                                  opacity: isPickingThis ? 0.5 : 1,
                                }]}
                                onPress={() => handlePickRequirement(req.id)}
                                disabled={pickingForReq !== null}
                              >
                                {isPickingThis ? (
                                  <ActivityIndicator size="small" color={colors.primary[500]} />
                                ) : (
                                  <Text style={{ fontSize: 13, color: isDark ? colors.primary[300] : colors.primary[700] }}>
                                    ↺ Replace
                                  </Text>
                                )}
                              </TouchableOpacity>
                            </View>
                          </View>
                        ) : (
                          <TouchableOpacity
                            style={[styles.reqUploadBtn, {
                              backgroundColor: isDark ? 'rgba(241,197,38,0.08)' : colors.primary[50],
                              borderColor: isDark ? 'rgba(241,197,38,0.3)' : colors.primary[200],
                              opacity: isPickingThis ? 0.5 : 1,
                            }]}
                            onPress={() => handlePickRequirement(req.id)}
                            disabled={pickingForReq !== null}
                            activeOpacity={0.7}
                          >
                            {isPickingThis ? (
                              <ActivityIndicator size="small" color={colors.primary[500]} />
                            ) : (
                              <Ionicons name="attach" size={18} color={isDark ? colors.primary[300] : colors.primary[700]} />
                            )}
                            <Text style={[styles.reqUploadBtnText, {
                              color: isDark ? colors.primary[300] : colors.primary[700],
                            }]}>
                              {isPickingThis ? 'Uploading...' : 'Choose image or file' + uploadLimit}
                            </Text>
                          </TouchableOpacity>
                        )
                      ) : (
                        <View style={[styles.reqPhysicalBadge, {
                          backgroundColor: isDark ? 'rgba(99,102,241,0.1)' : '#EEF2FF',
                        }]}>
                          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                            <Ionicons name="clipboard" size={12} color={isDark ? '#A5B4FC' : '#4F46E5'} />
                            <Text style={{ fontSize: 12, color: isDark ? '#A5B4FC' : '#4F46E5' }}>
                              Bring physical copy
                            </Text>
                          </View>
                        </View>
                      )}
                    </View>
                  );
                })}
                <View style={styles.navRow}>
                  <TouchableOpacity
                    style={[styles.backButton, { backgroundColor: isDark ? colors.neutral[700] : colors.neutral[100] }]}
                    onPress={() => setStep(1)}
                    disabled={pickingForReq !== null}
                  >
                    <Text style={[styles.backButtonText, { color: isDark ? colors.neutral[200] : colors.secondary[700] }]}>‹ Back</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[styles.primaryButton, { opacity: allDigitalUploaded ? 1 : 0.5 }]}
                    disabled={!allDigitalUploaded || pickingForReq !== null}
                    onPress={() => setStep(3)}
                  >
                    <Text style={styles.primaryButtonText}>Next ›</Text>
                  </TouchableOpacity>
                </View>
              </View>
            )}

            {/* Step 3: Review & Submit */}
            {step === 3 && (
              <View style={[styles.card, { backgroundColor: isDark ? colors.neutral[800] : '#FFFFFF' }]}>
                <Text style={[styles.cardTitle, { color: isDark ? colors.neutral[100] : colors.secondary[900] }]}>
                  Review & Submit
                </Text>
                <View style={styles.reviewList}>
                  <View style={styles.reviewRow}>
                    <Text style={[styles.reviewLabel, { color: isDark ? colors.neutral[400] : colors.neutral[500] }]}>Type</Text>
                    <Text style={[styles.reviewValue, { color: isDark ? colors.neutral[100] : colors.secondary[900] }]}>{selectedScheduler?.label}</Text>
                  </View>
                  <View style={styles.reviewRow}>
                    <Text style={[styles.reviewLabel, { color: isDark ? colors.neutral[400] : colors.neutral[500] }]}>Location</Text>
                    <Text style={[styles.reviewValue, { color: isDark ? colors.neutral[100] : colors.secondary[900] }]}>{selectedScheduler?.location}</Text>
                  </View>
                  <View style={styles.reviewRow}>
                    <Text style={[styles.reviewLabel, { color: isDark ? colors.neutral[400] : colors.neutral[500] }]}>Date</Text>
                    <Text style={[styles.reviewValue, { color: isDark ? colors.neutral[100] : colors.secondary[900] }]}>{selectedDate}</Text>
                  </View>
                  <View style={styles.reviewRow}>
                    <Text style={[styles.reviewLabel, { color: isDark ? colors.neutral[400] : colors.neutral[500] }]}>Session</Text>
                    <Text style={[styles.reviewValue, { color: isDark ? colors.neutral[100] : colors.secondary[900] }]}>
                      {selectedSession === SESSION.MORNING ? 'Morning (7:30 AM – 11:30 AM)' : 'Afternoon (1:00 PM – 4:00 PM)'}
                    </Text>
                  </View>
                  {uploadedRequirements.length > 0 && (
                    <View style={styles.reviewRow}>
                      <Text style={[styles.reviewLabel, { color: isDark ? colors.neutral[400] : colors.neutral[500] }]}>
                        Requirements
                      </Text>
                      <Text style={[styles.reviewValue, { color: colors.success[600] }]}>
                        {uploadedRequirements.length} file{uploadedRequirements.length !== 1 ? 's' : ''} uploaded
                      </Text>
                    </View>
                  )}
                </View>

                {purposeRequired && <View style={[styles.purposeSection, { borderTopColor: isDark ? colors.neutral[700] : colors.neutral[200] }]}>
                  <Text style={[styles.purposeLabel, { color: isDark ? colors.neutral[300] : colors.neutral[700] }]}>
                    Purpose / Reason for Visit
                    {purposeRequired ? ' *' : ''}
                  </Text>
                  <Text style={[styles.purposeMeta, { color: isDark ? colors.neutral[500] : colors.neutral[500] }]}>
                    {purposeRequired ? 'Required' : 'Optional'} · {purpose.length}/250
                  </Text>
                  <TextInput
                    value={purpose}
                    onChangeText={(text) => handlePurposeChange(text.slice(0, 250))}
                    multiline
                    numberOfLines={4}
                    maxLength={250}
                    textAlignVertical="top"
                    placeholder={
                      purposeRequired
                        ? 'Briefly describe the reason for your appointment (Required)'
                        : 'Briefly describe the reason for your appointment (optional)'
                    }
                    placeholderTextColor={isDark ? colors.neutral[500] : colors.neutral[400]}
                    style={[
                      styles.purposeInput,
                      {
                        backgroundColor: isDark ? colors.neutral[700] : colors.neutral[50],
                        borderColor:
                          showPurposeRequiredError && purposeRequired && !trimmedPurpose
                            ? colors.error[400]
                            : isDark
                            ? colors.neutral[600]
                            : colors.neutral[200],
                        color: isDark ? colors.neutral[100] : colors.secondary[900],
                      },
                    ]}
                  />
                </View>}

                <View style={styles.navRow}>
                  <TouchableOpacity
                    style={[styles.backButton, { backgroundColor: isDark ? colors.neutral[700] : colors.neutral[100] }]}
                    onPress={() => {
                      setShowPurposeRequiredError(false);
                      setStep(requirements.length > 0 ? 2 : 1);
                    }}
                  >
                    <Text style={[styles.backButtonText, { color: isDark ? colors.neutral[200] : colors.secondary[700] }]}>‹ Back</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[styles.submitButton, { opacity: submitting ? 0.5 : 1 }]}
                    onPress={handleSubmit}
                    disabled={submitting}
                  >
                    {submitting && <ActivityIndicator size="small" color="#FFFFFF" style={{ marginRight: 8 }} />}
                    <Text style={styles.submitButtonText}>
                      {submitting ? 'Submitting...' : 'Submit Appointment'}
                    </Text>
                  </TouchableOpacity>
                </View>
              </View>
            )}
          </>
        )}
      </ScrollView>

      {/* Cancel Confirmation Modal */}
      <Modal visible={cancelSlotId !== null} transparent animationType="fade">
        <View style={styles.modalOverlay}>
          <View style={[styles.modalCard, { backgroundColor: isDark ? colors.neutral[800] : '#FFFFFF' }]}>
            <View style={styles.modalHeader}>
              <View style={[styles.modalWarningIcon, { backgroundColor: isDark ? 'rgba(239,68,68,0.2)' : colors.error[50] }]}>
                <Ionicons name="warning" size={20} color={colors.error[500]} />
              </View>
              <Text style={[styles.modalTitle, { color: isDark ? colors.neutral[100] : colors.secondary[900] }]}>Cancel Appointment</Text>
            </View>
            <Text style={[styles.modalBody, { color: isDark ? colors.neutral[400] : colors.neutral[600] }]}>
              Are you sure you want to cancel your appointment? This action cannot be undone.
            </Text>
            <View style={styles.modalActions}>
              <TouchableOpacity
                style={[styles.modalSecondaryBtn, { backgroundColor: isDark ? colors.neutral[700] : colors.neutral[100] }]}
                onPress={() => setCancelSlotId(null)}
                disabled={cancelling}
              >
                <Text style={[styles.modalSecondaryText, { color: isDark ? colors.neutral[200] : colors.neutral[700] }]}>Keep</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.dangerButton, { opacity: cancelling ? 0.5 : 1 }]}
                onPress={handleCancel}
                disabled={cancelling}
              >
                {cancelling && <ActivityIndicator size="small" color="#FFFFFF" style={{ marginRight: 6 }} />}
                <Text style={styles.dangerButtonText}>{cancelling ? 'Cancelling...' : 'Yes, Cancel'}</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* Image Lightbox — Requirement previews */}
      <Modal
        visible={lightboxUri !== null}
        transparent
        animationType="fade"
        statusBarTranslucent
        onRequestClose={() => setLightboxUri(null)}
      >
        <TouchableOpacity
          style={styles.lightboxOverlay}
          activeOpacity={1}
          onPress={() => setLightboxUri(null)}
        >
          {lightboxUri && (
            <Image
              source={{ uri: lightboxUri }}
              style={styles.lightboxImage}
              resizeMode="contain"
            />
          )}
          <TouchableOpacity
            style={styles.lightboxClose}
            onPress={() => setLightboxUri(null)}
            hitSlop={{ top: 12, left: 12, right: 12, bottom: 12 }}
          >
            <Ionicons name="close" size={16} color="#FFFFFF" />
          </TouchableOpacity>
        </TouchableOpacity>
      </Modal>
    </SafeAreaView>
  );
};

// ── Styles ───────────────────────────────────────────────────────────────────

const styles = StyleSheet.create({
  container: { flex: 1 },
  scrollView: { flex: 1 },
  scrollContent: { padding: 16, paddingBottom: 96 },
  topMenuRow: { marginBottom: 12 },
  menuButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  loadingContainer: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  loadingText: { marginTop: 12, fontSize: 14 },

  headerBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 20,
    borderRadius: 16,
    marginBottom: 16,
    gap: 14,
  },
  headerIcon: { marginTop: 1 },
  headerTitle: { fontSize: 22, fontWeight: 'bold', color: '#FFFFFF' },
  headerSubtitle: { fontSize: 13, color: 'rgba(255,255,255,0.8)', marginTop: 2 },

  alertBox: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 14,
    borderRadius: 12,
    borderWidth: 1,
    marginBottom: 12,
  },

  card: { borderRadius: 16, padding: 16, marginBottom: 16 },
  cardTitle: { fontSize: 18, fontWeight: '600', marginBottom: 12 },
  cardBody: { fontSize: 14, lineHeight: 20, marginBottom: 16 },

  statusRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 12 },
  statusLabel: { fontSize: 14 },
  statusBadge: { paddingHorizontal: 12, paddingVertical: 4, borderRadius: 20 },
  statusText: { fontSize: 12, fontWeight: '600' },

  rejectionHeader: { flexDirection: 'row', gap: 12, marginBottom: 16 },
  rejectionIcon: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  reasonBox: { padding: 14, borderRadius: 10, borderWidth: 1, marginBottom: 16 },

  primaryButton: {
    backgroundColor: colors.primary[500],
    paddingVertical: 12,
    paddingHorizontal: 20,
    borderRadius: 12,
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'center',
  },
  primaryButtonText: { color: colors.secondary[900], fontWeight: '600', fontSize: 15 },

  dangerButton: {
    backgroundColor: colors.error[500],
    paddingVertical: 12,
    paddingHorizontal: 20,
    borderRadius: 12,
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'center',
  },
  dangerButtonText: { color: '#FFFFFF', fontWeight: '600', fontSize: 15 },

  submitButton: {
    backgroundColor: colors.primary[500],
    paddingVertical: 14,
    paddingHorizontal: 24,
    borderRadius: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  submitButtonText: { color: colors.secondary[900], fontWeight: '600', fontSize: 15 },

  backButton: { paddingVertical: 12, paddingHorizontal: 20, borderRadius: 12 },
  backButtonText: { fontWeight: '600', fontSize: 15 },

  // Stepper
  stepperRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 20,
    paddingHorizontal: 4,
  },
  stepItem: { alignItems: 'center', minWidth: 64 },
  stepCircle: {
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepNumber: { fontSize: 12, fontWeight: '600' },
  stepLabel: { fontSize: 10, marginTop: 4, textAlign: 'center', fontWeight: '500' },
  stepLine: { flex: 1, height: 1.5, marginHorizontal: 6, marginBottom: 14 },

  // Scheduler cards
  schedulerCard: {
    padding: 16,
    borderRadius: 14,
    borderWidth: 1,
    marginBottom: 12,
  },
  schedulerLabel: { fontSize: 16, fontWeight: '600', marginBottom: 4 },
  schedulerLocation: { fontSize: 12, marginBottom: 8 },
  schedulerSub: { fontSize: 13, marginBottom: 16 },
  dayPills: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 8 },
  dayPill: { paddingHorizontal: 10, paddingVertical: 3, borderRadius: 8 },
  dayPillText: { fontSize: 11, fontWeight: '500' },
  slotInfo: { marginTop: 4 },
  slotText: { fontSize: 12 },
  schedulerNotes: { fontSize: 12, fontStyle: 'italic', marginTop: 6 },

  // Calendar
  calendar: { borderWidth: 1, borderRadius: 12, overflow: 'hidden', marginBottom: 16 },
  calendarHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
  },
  calendarNav: { fontSize: 24, fontWeight: '300', paddingHorizontal: 8 },
  calendarTitle: { fontSize: 15, fontWeight: '600' },
  calendarDayHeaders: { flexDirection: 'row' },
  calendarDayHeaderCell: { flex: 1, paddingVertical: 8, alignItems: 'center' },
  calendarDayHeaderText: { fontSize: 12, fontWeight: '500' },
  calendarGrid: { flexDirection: 'row', flexWrap: 'wrap' },
  calendarCell: {
    width: '14.28%',
    aspectRatio: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 2,
  },
  calendarDayText: { fontSize: 13 },
  availableDot: { width: 4, height: 4, borderRadius: 2, marginTop: 2 },

  loadingRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 12 },
  loadingSmallText: { fontSize: 13 },

  // Sessions
  sessionSection: { marginBottom: 16 },
  sessionTitle: { fontSize: 14, marginBottom: 12 },
  sessionRow: { flexDirection: 'row', gap: 12 },
  sessionCard: {
    flex: 1,
    padding: 16,
    borderRadius: 12,
    borderWidth: 2,
  },
  sessionName: { fontSize: 16, fontWeight: '600' },
  sessionTime: { fontSize: 12, marginTop: 2 },

  // Navigation row
  navRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: 16,
    paddingTop: 16,
    borderTopWidth: 1,
    borderTopColor: 'rgba(0,0,0,0.05)',
  },

  // Review
  reviewList: { marginBottom: 16 },
  reviewRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: 'rgba(0,0,0,0.08)',
  },
  reviewLabel: { fontSize: 14 },
  reviewValue: { fontSize: 14, fontWeight: '500', flexShrink: 1, textAlign: 'right' },

  purposeSection: {
    marginBottom: 2,
    paddingTop: 12,
    borderTopWidth: 1,
  },
  purposeLabel: {
    fontSize: 14,
    fontWeight: '500',
    marginBottom: 2,
  },
  purposeMeta: {
    fontSize: 12,
    marginBottom: 8,
  },
  purposeInput: {
    minHeight: 96,
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
  },

  // Requirements
  reqItem: { padding: 14, borderWidth: 1, borderRadius: 12, marginBottom: 10 },
  reqLabel: { fontSize: 14, fontWeight: '500', marginBottom: 4 },
  reqNotes: { fontSize: 12, marginBottom: 6 },
  reqUploadHint: { fontSize: 12, fontStyle: 'italic' },
  reqUploadBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 12,
    borderRadius: 10,
    borderWidth: 1,
    borderStyle: 'dashed',
    marginTop: 8,
  },
  reqUploadBtnText: { fontSize: 13, fontWeight: '500' },
  reqThumbWrap: { marginTop: 8 },
  reqThumb: { width: '100%', height: 140, borderRadius: 10 },
  reqFilePreview: {
    borderRadius: 10,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  reqFileName: { fontSize: 13, fontWeight: '600', marginBottom: 2 },
  reqFileMeta: { fontSize: 11 },
  reqThumbActions: { flexDirection: 'row', gap: 8, marginTop: 8, flexWrap: 'wrap' },
  reqActionBtn: { paddingVertical: 6, paddingHorizontal: 12, borderRadius: 8 },
  reqPhysicalBadge: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 8,
    alignSelf: 'flex-start',
    marginTop: 8,
  },
  lightboxOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.92)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  lightboxImage: { width: '100%', height: '78%' },
  lightboxClose: {
    position: 'absolute',
    top: 52,
    right: 20,
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: 'rgba(255,255,255,0.15)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  lightboxCloseText: { color: '#FFFFFF', fontSize: 16, fontWeight: '600' },

  // Empty state
  emptyState: { padding: 32, borderRadius: 12, alignItems: 'center' },
  emptyIcon: { fontSize: 36, marginBottom: 12 },
  emptyText: { fontSize: 14, textAlign: 'center' },

  // Modal
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
  },
  modalCard: { width: '100%', maxWidth: 360, borderRadius: 16, padding: 20 },
  modalHeader: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 12 },
  modalWarningIcon: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  modalTitle: { fontSize: 18, fontWeight: '600' },
  modalBody: { fontSize: 14, lineHeight: 20, marginBottom: 20 },
  modalActions: { flexDirection: 'row', gap: 12, justifyContent: 'flex-end' },
  modalSecondaryBtn: { paddingVertical: 10, paddingHorizontal: 16, borderRadius: 10 },
  modalSecondaryText: { fontWeight: '500', fontSize: 14 },
});

export default AppointmentScreen;
