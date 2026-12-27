import { getFileSizeError } from '@mdsystem/core/validation/file-upload';
import { formatMediaUploadLimit, useMediaUploadLimit } from '../../hooks/useMediaUploadLimit';
import { axiosRequest } from '../../core';
/**
 * Health Chat Screen - Patient-to-Staff Chat
 * Refactored to use modular sub-components + WebSocket integration
 *
 * Ticket lifecycle: Create → Open (pending) → Ongoing (active) → Closed/Expired
 */

import React, { useState, useRef, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  FlatList,
  ActivityIndicator,
  KeyboardAvoidingView,
  StyleSheet,
  RefreshControl,
  TouchableOpacity,
  ScrollView,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import * as ImagePicker from 'expo-image-picker';
import * as DocumentPicker from 'expo-document-picker';
import { Ionicons } from '@expo/vector-icons';
import { useTheme, colors } from '../../context/ThemeContext';
import { useHealthChatBadge } from '../../context/HealthChatNotificationProvider';
import { toggleAppDrawer } from '../../navigation/drawer-utils';
import {
  Ticket,
  TicketMessage,
  getCurrentActiveTicket,
  getMostRecentTicket,
  getMyTickets,
  getMyTicket,
  getTicketMessages,
  createTicket,
  getChatRestrictions,
  requestChatPriority,
  type ChatRestriction,
  sendMessage,
  createMessageRequestId,
  closeTicket,
  uploadFile,
  unstageFile,
  extendSession,
} from '../../services/health-chat-service';
import { useHealthChatSocket, type SessionExtendedEvent } from '../../hooks/useHealthChatSocket';
import {
  MessageBubble,
  TypingIndicator,
  ChatHeader,
  ChatInput,
  TicketStatusBanner,
  ConfirmModal,
  CreateTicketForm,
  NewChatCTA,
} from '../../components/health-chat';
import { TopBar } from '../../components/layout/TopBar';

// ─── Helpers ────────────────────────────────────────────────────────────────

const compareChatMessages = (left: TicketMessage, right: TicketMessage) => {
  const parseOrder = (message: TicketMessage) => {
    const match = String(message.cursor || '').match(/^(.+)\|(\d+)$/);
    if (!match) return [new Date(message.stamp).getTime(), 0, Number(message.id) || 0];
    const fraction = match[1].match(/\.(\d+)/)?.[1] || '';
    return [Date.parse(match[1]), Number(fraction.padEnd(6, '0').slice(3, 6)), Number(match[2])];
  };
  const a = parseOrder(left);
  const b = parseOrder(right);
  return a[0] - b[0] || a[1] - b[1] || a[2] - b[2];
};

function formatTime(dateStr?: string) {
  if (!dateStr) return '';
  return new Date(dateStr).toLocaleTimeString('en-US', {
    hour: '2-digit',
    minute: '2-digit',
  });
}

/** Compute message grouping (isFirstInGroup / isLastInGroup) */
function computeGrouping(messages: TicketMessage[]) {
  return messages.map((msg, i) => {
    const prev = i > 0 ? messages[i - 1] : null;
    const next = i < messages.length - 1 ? messages[i + 1] : null;
    const isFirstInGroup =
      msg.promptType === 'system' ||
      !prev ||
      prev.promptType === 'system' ||
      prev.userType !== msg.userType;
    const isLastInGroup =
      msg.promptType === 'system' ||
      !next ||
      next.promptType === 'system' ||
      next.userType !== msg.userType;
    return { ...msg, isFirstInGroup, isLastInGroup };
  });
}

// ─── Screen ─────────────────────────────────────────────────────────────────

export const HealthChatScreen: React.FC = () => {
  const fileSizeMB = useMediaUploadLimit(axiosRequest);
  const uploadLimit = formatMediaUploadLimit(fileSizeMB);
  const { isDark } = useTheme();
  const navigation = useNavigation<any>();
  const { clearBadge } = useHealthChatBadge();

  // Clear notification badge whenever this screen comes into focus
  useFocusEffect(useCallback(() => {
    clearBadge();
  }, [clearBadge]));

  // ── State ─────────────────────────────────────────────────────────────────
  const [ticket, setTicket] = useState<Ticket | null>(null);
  const [messages, setMessages] = useState<TicketMessage[]>([]);
  const [inputValue, setInputValue] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isInitializing, setIsInitializing] = useState(true);
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [urgent, setUrgent] = useState(false);
  const [priorityConfirm, setPriorityConfirm] = useState<'create' | 'raise' | null>(null);
  const [restrictions, setRestrictions] = useState<ChatRestriction[]>([]);
  useFocusEffect(useCallback(() => {
    let active = true;
    getChatRestrictions().then(rows => { if (active) setRestrictions(rows); }).catch(() => {});
    return () => { active = false; };
  }, [showCreateForm]));
  const allRestriction = restrictions.find(row => row.scope === 'ALL' && Date.parse(row.expiresAt) > Date.now());
  const urgentRestriction = allRestriction || restrictions.find(row => row.scope === 'URGENT' && Date.parse(row.expiresAt) > Date.now());
  const urgencyNotice = 'Mark a concern urgent if you need prompt review, for example after a possible side effect from clinic medicine. For emergencies, contact local emergency services now.';
  const urgentConfirmation = 'For concerns like a new medication side effect, your request will be flagged as urgent in the clinic queue. Online staff can see an alert right away. A reply may take time.\n\nIn an emergency, contact local emergency services now. Do not wait for chat.';
  const [ticketPurpose, setTicketPurpose] = useState('');
  const [showCloseModal, setShowCloseModal] = useState(false);
  const [isStaffTyping, setIsStaffTyping] = useState(false);
  const [pendingAttachment, setPendingAttachment] = useState<{
    uri: string;
    name: string;
    type: string;
    kind: 'image' | 'file';
  } | null>(null);
  const [isUploading, setIsUploading] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [hasOlderMessages, setHasOlderMessages] = useState(false);
  const [isLoadingOlderMessages, setIsLoadingOlderMessages] = useState(false);
  const olderMessagesCursorRef = useRef<string | null>(null);
  const activeMessagesChatIdRef = useRef<string | null>(null);
  const messagesRequestSequenceRef = useRef(0);
  const messagesChatGenerationRef = useRef(0);
  const pendingMessageRequestsRef = useRef<Record<string, { signature: string; id: string }>>({});
  const stagedAttachmentRef = useRef<{ key: string; fileId: string } | null>(null);

  const flatListRef = useRef<FlatList>(null);
  const hasInitialized = useRef(false);
  const pendingBottomSnapRef = useRef(true);
  const preserveOlderScrollRef = useRef<{ height: number; offset: number } | null>(null);
  const skipNextAutoScrollRef = useRef(false);

  // ── Previous tickets history (for landing view) ───────────────────────────
  const [previousTickets, setPreviousTickets] = useState<Ticket[]>([]);
  const [isHistoryLoading, setIsHistoryLoading] = useState(false);

  // ── Session expiry warning ────────────────────────────────────────────────
  const [isSessionExpiringSoon, setIsSessionExpiringSoon] = useState(false);
  const [isExtendingSession, setIsExtendingSession] = useState(false);

  // ── Data loading ──────────────────────────────────────────────────────────
  const loadMessages = useCallback(async (chatId: string, options?: { snapToBottom?: boolean }) => {
    try {
      if (activeMessagesChatIdRef.current !== chatId) {
        messagesChatGenerationRef.current += 1;
        activeMessagesChatIdRef.current = chatId;
        olderMessagesCursorRef.current = null;
        setMessages([]);
        setIsLoadingOlderMessages(false);
      }
      const requestSequence = ++messagesRequestSequenceRef.current;
      if (options?.snapToBottom !== false) {
        pendingBottomSnapRef.current = true;
      }
      const fetchedMessages = await getTicketMessages(chatId);
      if (activeMessagesChatIdRef.current !== chatId || requestSequence !== messagesRequestSequenceRef.current) return;
      setMessages((current) => {
        const byId = new Map(current.map((message) => [String(message.id), message]));
        for (const message of fetchedMessages || []) byId.set(String(message.id), message);
        return [...byId.values()].sort(compareChatMessages);
      });
      setHasOlderMessages((fetchedMessages || []).length === 50);
      if (!olderMessagesCursorRef.current) olderMessagesCursorRef.current = fetchedMessages?.[0]?.cursor || null;
    } catch (err) {
      console.error('[HealthChat] Failed to load messages:', err);
      setError('Failed to load messages.');
    }
  }, []);

  const loadOlderMessages = useCallback(async () => {
    if (!ticket?.id || isLoadingOlderMessages || !hasOlderMessages) return;
    const sequence = messagesChatGenerationRef.current;
    setIsLoadingOlderMessages(true);
    try {
      const before = olderMessagesCursorRef.current || messages[0]?.cursor;
      if (!before) return;
      const older = await getTicketMessages(ticket.id, before, 50);
      if (activeMessagesChatIdRef.current !== ticket.id || sequence !== messagesChatGenerationRef.current) return;
      preserveOlderScrollRef.current = {
        height: listContentHeightRef.current,
        offset: listOffsetRef.current,
      };
      skipNextAutoScrollRef.current = true;
      setMessages((current) => {
        const byId = new Map(current.map((message) => [String(message.id), message]));
        for (const message of older || []) byId.set(String(message.id), message);
        return [...byId.values()].sort(compareChatMessages);
      });
      setHasOlderMessages((older || []).length === 50);
      olderMessagesCursorRef.current = older?.[0]?.cursor || before;
    } catch {
      if (sequence === messagesChatGenerationRef.current) {
        preserveOlderScrollRef.current = null;
        skipNextAutoScrollRef.current = false;
        setError('Failed to load older messages.');
      }
    } finally {
      if (sequence === messagesChatGenerationRef.current) setIsLoadingOlderMessages(false);
    }
  }, [ticket?.id, isLoadingOlderMessages, hasOlderMessages, messages]);

  useEffect(() => {
    const updateWarning = () => {
      const remaining = Date.parse(ticket?.expiresAt ?? '') - Date.now();
      setIsSessionExpiringSoon(ticket?.status === 'Ongoing' && remaining > 0 && remaining <= 48 * 3_600_000);
    };
    updateWarning();
    if (ticket?.status !== 'Ongoing') return;
    const timer = setInterval(updateWarning, 30_000);
    return () => clearInterval(timer);
  }, [ticket?.expiresAt, ticket?.status]);

  // ── Load previous tickets when landing is visible ─────────────────────────
  const loadPreviousTickets = useCallback(async () => {
    try {
      const [closedResult, expiredResult] = await Promise.allSettled([
        getMyTickets('Closed', 0, 10),
        getMyTickets('Expired', 0, 10),
      ]);
      const closed = closedResult.status === 'fulfilled' ? (closedResult.value?.chats ?? []) : [];
      const expired = expiredResult.status === 'fulfilled' ? (expiredResult.value?.chats ?? []) : [];
      const merged = [...closed, ...expired].sort(
        (a, b) =>
          new Date(b.session_end ?? b.archived_at ?? b.session_start ?? '').getTime() -
          new Date(a.session_end ?? a.archived_at ?? a.session_start ?? '').getTime(),
      );
      setPreviousTickets(merged.slice(0, 5));
    } catch {}
  }, []);

  const appendMessage = useCallback((message: TicketMessage) => {
    setMessages(prev => prev.some(m => String(m.id) === String(message.id))
      ? prev : [...prev, message].sort(compareChatMessages));
  }, []);

  const applyExpiry = useCallback((chatId: string, expiresAt: string) => {
    if (!Number.isFinite(Date.parse(expiresAt))) return;
    setTicket(prev => String(prev?.id) === String(chatId) && prev?.status === 'Ongoing'
      && Date.parse(expiresAt) > (Date.parse(prev.expiresAt ?? '') || 0)
      ? { ...prev, expiresAt }
      : prev);
  }, []);

  const applyMessageActivity = useCallback((chatId: string, message: TicketMessage) => {
    const stamp = Date.parse(message.cursor?.split('|')[0] || message.stamp);
    if (Number.isFinite(stamp)) {
      applyExpiry(chatId, new Date(stamp + 3 * 86_400_000).toISOString());
    }
  }, [applyExpiry]);

  // ── Socket integration ────────────────────────────────────────────────────
  const { isConnected: isSocketConnected, emitTyping } = useHealthChatSocket({
    chatId: ticket?.id ?? null,
    chatStatus: ticket?.status ?? '',
    onNewMessage: useCallback((message: TicketMessage) => {
      appendMessage(message);
      applyMessageActivity(message.consultationVirtualId, message);
    }, [appendMessage, applyMessageActivity]),
    onSessionExtended: useCallback(({ chatId, expiresAt, chat }: SessionExtendedEvent) => {
      applyExpiry(chatId, expiresAt);
      if (chat?.lastMessage) appendMessage(chat.lastMessage);
    }, [applyExpiry, appendMessage]),
    onTyping: useCallback((isTyping: boolean) => {
      setIsStaffTyping(isTyping);
    }, []),
    onTicketApproved: useCallback((chat: Ticket) => {
      setTicket(chat);
      if (chat.id) loadMessages(chat.id);
    }, [loadMessages]),
    onTicketClosed: useCallback(() => {
      setTicket((prev) => (prev ? { ...prev, status: 'Closed' } : null));
      setIsStaffTyping(false);
    }, []),
  });

  const listContentHeightRef = useRef(0);
  const listOffsetRef = useRef(0);

  const handleMessagesContentSizeChange = useCallback((_width: number, height: number) => {
    listContentHeightRef.current = height;
    const previous = preserveOlderScrollRef.current;
    if (previous) {
      preserveOlderScrollRef.current = null;
      flatListRef.current?.scrollToOffset({
        offset: previous.offset + Math.max(0, height - previous.height),
        animated: false,
      });
      return;
    }
    scrollToBottom(false);
  }, []);

  const scrollToBottom = useCallback((animated: boolean = true) => {
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        flatListRef.current?.scrollToEnd({ animated });
      });
    });
  }, []);

  useEffect(() => {
    if (skipNextAutoScrollRef.current) {
      skipNextAutoScrollRef.current = false;
      return;
    }
    if (preserveOlderScrollRef.current) return;
    const shouldSnap = pendingBottomSnapRef.current;
    pendingBottomSnapRef.current = false;
    scrollToBottom(!shouldSnap);
  }, [messages, scrollToBottom]);

  useEffect(() => {
    if (hasInitialized.current) return;
    hasInitialized.current = true;
    initializeHealthChat();
  }, []);

  useEffect(() => {
    const { id, status, expiresAt } = ticket || {};
    if (!id || (status !== 'Open' && status !== 'Ongoing')) return;
    let cancelled = false;
    let checking = false;
    let deadlineTimer: ReturnType<typeof setTimeout>;

    async function refreshTicket() {
      if (!id || cancelled || checking) return;
      checking = true;
      try {
        const updated = await getMyTicket(id);
        if (cancelled || !updated) return;
        setTicket(prev => {
          if (prev?.id !== id || (prev.status !== 'Open' && prev.status !== 'Ongoing')) return prev;
          if (updated.status === 'Open' && prev.status === 'Ongoing') return prev;
          if (updated.status === 'Ongoing' && Date.parse(prev.expiresAt ?? '') > Date.parse(updated.expiresAt ?? '')) return prev;
          return updated;
        });
        if (updated.status !== status || updated.expiresAt !== expiresAt || !isSocketConnected) {
          await loadMessages(id, { snapToBottom: false });
        }
      } catch (err) {
        console.error('[HealthChat] Ticket refresh failed:', err);
      } finally {
        checking = false;
      }
    }

    const deadline = Date.parse(expiresAt ?? '');
    if (status === 'Ongoing' && Number.isFinite(deadline)) {
      const checkDeadline = async () => {
        await refreshTicket();
        if (!cancelled) deadlineTimer = setTimeout(checkDeadline, 5_000);
      };
      deadlineTimer = setTimeout(checkDeadline, Math.max(0, deadline - Date.now()));
    }
    const poll = status === 'Open' || !isSocketConnected ? setInterval(refreshTicket, 15_000) : undefined;
    return () => {
      cancelled = true;
      clearTimeout(deadlineTimer);
      clearInterval(poll);
    };
  }, [ticket?.id, ticket?.status, ticket?.expiresAt, isSocketConnected, loadMessages]);

  // ── Handlers ──────────────────────────────────────────────────────────────
  async function initializeHealthChat() {
    try {
      setIsInitializing(true);
      setError(null);

      const activeTicket = await getCurrentActiveTicket();
      if (activeTicket) {
        setTicket(activeTicket);
        await loadMessages(activeTicket.id);
        return;
      }

      const mostRecent = await getMostRecentTicket();
      if (mostRecent) {
        setTicket(mostRecent);
        await loadMessages(mostRecent.id);
      }
    } catch {
      setError('Failed to load health chat. Please try again.');
    } finally {
      setIsInitializing(false);
    }
  }

  async function handleCreateTicket() {
    if (isLoading || allRestriction) return;
    if (!ticketPurpose.trim()) {
      setError('Please describe your health concern.');
      return;
    }

    try {
      setIsLoading(true);
      setError(null);
      const result = await createTicket(ticketPurpose.trim(), null, urgent && !urgentRestriction);
      if (result.success && result.chat) {
        setTicket(result.chat);
        setMessages([]);
        setShowCreateForm(false);
        setTicketPurpose('');
        setUrgent(false);
        if (result.chat.id) {
          await loadMessages(result.chat.id);
        }
      } else {
        setError(result.message || 'Failed to create ticket.');
      }
    } catch (err: any) {
      setError(err.message || 'Failed to create ticket. Please try again.');
    } finally {
      setIsLoading(false);
    }
  }

  async function handleRequestPriority() {
    if (!ticket || isLoading || urgentRestriction) return;
    const id = ticket.id;
    setIsLoading(true);
    setError(null);
    try {
      await requestChatPriority(id);
      const updated = await getMyTicket(id);
      setTicket(current => current?.id === id && updated ? updated : current);
    } catch (err: any) {
      setError(err.message || 'Could not request priority review.');
    } finally {
      setIsLoading(false);
    }
  }

  async function handleSendMessage() {
    const text = inputValue.trim();
    if (!ticket?.id) return;
    if (!text && !pendingAttachment) return;

    try {
      setIsLoading(true);
      setError(null);
      emitTyping(false);

      if (pendingAttachment) {
        setIsUploading(true);
        let filename: string;
        try {
          const attachmentKey = JSON.stringify([pendingAttachment.uri, pendingAttachment.name, pendingAttachment.type]);
          if (stagedAttachmentRef.current?.key === attachmentKey) {
            filename = stagedAttachmentRef.current.fileId;
          } else {
            filename = await uploadFile(pendingAttachment.uri, pendingAttachment.name, pendingAttachment.type);
            stagedAttachmentRef.current = { key: attachmentKey, fileId: filename };
          }
        } finally {
          setIsUploading(false);
        }
        const signature = JSON.stringify([ticket.id, 'file', filename, text || null]);
        const pending = pendingMessageRequestsRef.current.file;
        const requestId = pending?.signature === signature ? pending.id : createMessageRequestId();
        pendingMessageRequestsRef.current.file = { signature, id: requestId };
        const result = await sendMessage(ticket.id, text || null, filename, 'file', requestId);
        if (result.success && result.message && activeMessagesChatIdRef.current === ticket.id) {
          appendMessage(result.message);
          applyMessageActivity(ticket.id, result.message);
          delete pendingMessageRequestsRef.current.file;
          stagedAttachmentRef.current = null;
          setPendingAttachment(null);
          setInputValue('');
        }
      } else {
        const signature = JSON.stringify([ticket.id, 'text', text]);
        const pending = pendingMessageRequestsRef.current.text;
        const requestId = pending?.signature === signature ? pending.id : createMessageRequestId();
        pendingMessageRequestsRef.current.text = { signature, id: requestId };
        const result = await sendMessage(ticket.id, text, null, 'text', requestId);
        if (result.success && result.message && activeMessagesChatIdRef.current === ticket.id) {
          appendMessage(result.message);
          applyMessageActivity(ticket.id, result.message);
          delete pendingMessageRequestsRef.current.text;
          setInputValue('');
        }
      }
    } catch (err: any) {
      if (activeMessagesChatIdRef.current === ticket.id) {
        setError(err.response?.data?.message || err.message || 'Failed to send message.');
      }
    } finally {
      setIsLoading(false);
      setIsUploading(false);
    }
  }

  async function handlePickImage() {
    const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (status !== 'granted') {
      setError('Permission to access your photo library is required.');
      return;
    }

    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      quality: 0.8,
      allowsEditing: false,
    });

    if (!result.canceled && result.assets.length > 0) {
      const asset = result.assets[0];
      const sizeError = getFileSizeError({ size: asset.fileSize }, fileSizeMB);
      if (sizeError) {
        setError(sizeError);
        return;
      }
      const name = asset.fileName ?? asset.uri.split('/').pop() ?? 'image.jpg';
      const type = asset.mimeType ?? 'image/jpeg';
      setPendingAttachment({ uri: asset.uri, name, type, kind: 'image' });
    }
  }

  async function handlePickFile() {
    const result = await DocumentPicker.getDocumentAsync({
      multiple: false,
      copyToCacheDirectory: true,
      type: ['application/pdf', 'video/mp4', 'video/quicktime'],
    });

    if (!result.canceled && result.assets.length > 0) {
      const asset = result.assets[0];
      const sizeError = getFileSizeError(asset, fileSizeMB);
      if (sizeError) {
        setError(sizeError);
        return;
      }
      const name = asset.name ?? asset.uri.split('/').pop() ?? 'attachment.pdf';
      const type = asset.mimeType ?? 'application/pdf';
      setPendingAttachment({ uri: asset.uri, name, type, kind: 'file' });
    }
  }

  async function handleCloseTicket() {
    if (!ticket?.id) return;
    setShowCloseModal(false);

    try {
      setIsLoading(true);
      const result = await closeTicket(ticket.id);
      if (result.success) {
        setTicket(prev => prev?.id === ticket.id ? { ...prev, ...result.chat, status: 'Closed' } : prev);
        if (activeMessagesChatIdRef.current === ticket.id) await loadMessages(ticket.id);
      }
    } catch (err: any) {
      setError(err.message || 'Failed to close ticket.');
    } finally {
      setIsLoading(false);
    }
  }

  async function handleCancelTicket() {
    if (!ticket?.id) return;

    try {
      setIsLoading(true);
      setError(null);
      const result = await closeTicket(ticket.id);
      if (result.success) {
        activeMessagesChatIdRef.current = null;
        messagesChatGenerationRef.current += 1;
        messagesRequestSequenceRef.current += 1;
        olderMessagesCursorRef.current = null;
        setIsLoadingOlderMessages(false);
        setTicket(null);
        setMessages([]);
      } else {
        setError(result.message || 'Failed to cancel request.');
      }
    } catch (err: any) {
      setError(err.message || 'Failed to cancel request.');
    } finally {
      setIsLoading(false);
    }
  }

  const handleInputChange = useCallback(
    (text: string) => {
      setInputValue(text);
      if (text.length > 0) {
        emitTyping(true);
      } else {
        emitTyping(false);
      }
    },
    [emitTyping],
  );

  // ── Session extension ─────────────────────────────────────────────────────
  async function handleExtendSession() {
    if (!ticket?.id || isExtendingSession) return;
    setIsExtendingSession(true);
    setError(null);
    try {
      const result = await extendSession(ticket.id);
      if (result.success && result.chat?.expiresAt) {
        applyExpiry(ticket.id, result.chat.expiresAt);
        if (activeMessagesChatIdRef.current === ticket.id) await loadMessages(ticket.id);
      } else {
        setError(result.message || 'Failed to extend session.');
      }
    } catch (err: any) {
      setError(err.message || 'Failed to extend session.');
    } finally {
      setIsExtendingSession(false);
    }
  }

  const handleSelectPreviousTicket = useCallback(
    async (selectedTicket: Ticket) => {
      if (!selectedTicket?.id) return;
      if (ticket?.id === selectedTicket.id) return;

      setError(null);
      setIsHistoryLoading(true);
      setTicket(selectedTicket);
      setMessages([]);

      try {
        await loadMessages(selectedTicket.id);
      } catch {
        setError('Failed to load conversation history.');
      } finally {
        setIsHistoryLoading(false);
      }
    },
    [ticket?.id, loadMessages],
  );

  // ── Derived values ────────────────────────────────────────────────────────
  const shouldShowLanding =
    !isInitializing &&
    (!ticket || ['Closed', 'Expired'].includes(ticket?.status));

  // Load previous tickets when landing is visible
  useEffect(() => {
    if (shouldShowLanding) loadPreviousTickets();
  }, [shouldShowLanding, loadPreviousTickets]);

  const groupedMessages = computeGrouping(messages);

  // ── Loading State ─────────────────────────────────────────────────────────
  if (isInitializing) {
    return (
      <SafeAreaView
        style={[
          styles.container,
          { backgroundColor: isDark ? colors.neutral[900] : colors.neutral[50] },
        ]}
        edges={['top', 'left', 'right']}
      >
        <TopBar title="Health Chat" onMenuPress={() => toggleAppDrawer(navigation)} />
        <View style={styles.centeredContainer}>
          <ActivityIndicator size="large" color={colors.primary[500]} />
          <Text
            style={[
              styles.loadingText,
              { color: isDark ? colors.neutral[400] : colors.neutral[500] },
            ]}
          >
            Loading health chat...
          </Text>
        </View>
      </SafeAreaView>
    );
  }

  // ── Render ────────────────────────────────────────────────────────────────
  return (
    <SafeAreaView
      style={[
        styles.container,
        { backgroundColor: isDark ? colors.neutral[900] : colors.neutral[50] },
      ]}
      edges={['top', 'left', 'right']}
    >
      <TopBar title="Health Chat" onMenuPress={() => toggleAppDrawer(navigation)} />

      {/* Error Banner */}
      {error && (
        <View
          style={[
            styles.errorBanner,
            {
              backgroundColor: isDark ? 'rgba(239, 68, 68, 0.1)' : colors.error[50],
              borderColor: isDark ? 'rgba(239, 68, 68, 0.3)' : colors.error[200],
            },
          ]}
        >
          <Text style={[styles.errorBannerText, { color: isDark ? colors.error[400] : colors.error[600] }]}>
            {error}
          </Text>
        </View>
      )}

      {/* Landing: No active ticket → previous tickets list + CTA */}
      {shouldShowLanding && !showCreateForm && (
        <>
          <NewChatCTA
            ticket={ticket}
            messages={messages}
            isHistoryLoading={isHistoryLoading}
            onStartNew={() => setShowCreateForm(true)}
            formatTime={formatTime}
          />
          {/* Previous sessions list (mirrors mds-patient previous tickets section) */}
          {previousTickets.length > 0 && (
            <View style={[styles.prevTicketsContainer, { backgroundColor: isDark ? colors.neutral[900] : colors.neutral[50] }]}>
              <Text style={[styles.prevTicketsLabel, { color: isDark ? colors.neutral[400] : colors.neutral[500] }]}>
                PREVIOUS SESSIONS
              </Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                {previousTickets.map((t) => (
                  <TouchableOpacity
                    key={t.id}
                    activeOpacity={0.85}
                    onPress={() => handleSelectPreviousTicket(t)}
                    style={[
                      styles.prevTicketCard,
                      ticket?.id === t.id && styles.prevTicketCardSelected,
                      {
                        backgroundColor: isDark ? colors.neutral[800] : '#FFFFFF',
                        borderColor:
                          ticket?.id === t.id
                            ? colors.primary[500]
                            : (isDark ? colors.neutral[700] : colors.neutral[200]),
                      },
                    ]}
                  >
                    <View style={[
                      styles.prevTicketBadge,
                      { backgroundColor: t.status === 'Expired' ? 'rgba(239,68,68,0.12)' : 'rgba(34,197,94,0.12)' },
                    ]}>
                      <Text style={[
                        styles.prevTicketStatus,
                        { color: t.status === 'Expired' ? colors.error[600] : colors.success[600] },
                      ]}>
                        {t.status}
                      </Text>
                    </View>
                    <Text style={[styles.prevTicketPurpose, { color: isDark ? colors.neutral[200] : colors.secondary[900] }]} numberOfLines={2}>
                      {t.purpose}
                    </Text>
                    {(t.session_end ?? t.session_start) && (
                      <Text style={[styles.prevTicketDate, { color: isDark ? colors.neutral[500] : colors.neutral[400] }]}>
                        {formatTime(t.session_end ?? t.session_start)}
                      </Text>
                    )}
                    <Text style={[styles.prevTicketHint, { color: ticket?.id === t.id ? colors.primary[500] : (isDark ? colors.neutral[500] : colors.neutral[400]) }]}>
                      {ticket?.id === t.id ? 'Viewing history' : 'Tap to view history'}
                    </Text>
                  </TouchableOpacity>
                ))}
              </ScrollView>
            </View>
          )}
        </>
      )}

      {/* Create Ticket Form */}
      {shouldShowLanding && showCreateForm && (
        <CreateTicketForm
          purpose={ticketPurpose}
          onPurposeChange={setTicketPurpose}
          urgent={urgent && !urgentRestriction}
          onUrgentChange={setUrgent}
          urgencyNotice={urgencyNotice}
          restrictionMessage={urgentRestriction
            ? `${allRestriction ? 'New' : 'Urgent'} requests are suspended until ${new Date(urgentRestriction.expiresAt).toLocaleString()}. Contact the clinic for help.`
            : null}
          blocked={Boolean(allRestriction)}
          onSubmit={() => urgent && !urgentRestriction ? setPriorityConfirm('create') : handleCreateTicket()}
          onCancel={() => {
            setShowCreateForm(false);
            setTicketPurpose('');
            setUrgent(false);
            setError(null);
          }}
          isLoading={isLoading}
          error={error}
        />
      )}

      {/* Active Chat — Open (pending) or Ongoing */}
      {!isInitializing && ticket && ['Open', 'Ongoing'].includes(ticket.status) && (
        <KeyboardAvoidingView
          behavior="padding"
          style={styles.flex1}
          keyboardVerticalOffset={0}
        >
          {/* Chat Header */}
          <ChatHeader
            ticketStatus={ticket.status}
            isSocketConnected={isSocketConnected}
            isStaffTyping={isStaffTyping}
            isLoading={isLoading}
            onRefresh={() => ticket?.id && loadMessages(ticket.id)}
            onOpenCloseModal={() => setShowCloseModal(true)}
          />

          {/* Session expiry warning banner */}
          {isSessionExpiringSoon && ticket.status === 'Ongoing' && (
            <View
              style={[
                styles.expiryBanner,
                {
                  backgroundColor: isDark ? 'rgba(245,158,11,0.15)' : '#FFFBEB',
                  borderColor: isDark ? 'rgba(245,158,11,0.4)' : '#FDE68A',
                },
              ]}
            >
              <Ionicons name="time" size={16} color={isDark ? '#FBBF24' : '#92400E'} />
              <View style={{ flex: 1 }}>
                <Text style={[styles.expiryTitle, { color: isDark ? colors.neutral[100] : colors.secondary[900] }]}>
                  Session expiring soon
                </Text>
                {ticket.expiresAt && (
                  <Text style={[styles.expirySubtitle, { color: isDark ? colors.neutral[400] : colors.neutral[600] }]}>
                    Expires {new Date(ticket.expiresAt).toLocaleString('en-PH', { month: 'short', day: '2-digit', hour: '2-digit', minute: '2-digit' })}
                  </Text>
                )}
              </View>
              <TouchableOpacity
                style={[styles.extendBtn, { opacity: isExtendingSession ? 0.6 : 1 }]}
                onPress={handleExtendSession}
                disabled={isExtendingSession}
                activeOpacity={0.8}
              >
                {isExtendingSession ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <Text style={styles.extendBtnText}>Extend</Text>
                )}
              </TouchableOpacity>
            </View>
          )}

          {ticket.urgent ? (
            <Text style={{ color: isDark ? '#FECACA' : '#991B1B', fontWeight: '700', paddingHorizontal: 16 }}>Marked urgent</Text>
          ) : !ticket.urgencyRequested && !urgentRestriction && (
            <TouchableOpacity accessibilityRole="button" disabled={isLoading} onPress={() => setPriorityConfirm('raise')}>
              <Text style={{ color: isDark ? '#93C5FD' : '#1D4ED8', padding: 12 }}>Request priority review</Text>
            </TouchableOpacity>
          )}
          {/* Status Banner */}
          <TicketStatusBanner
            status={ticket.status}
            purpose={ticket.purpose}
            isLoading={isLoading}
            onCancel={handleCancelTicket}
          />

          {/* Messages List */}
          <FlatList
            ref={flatListRef}
            data={groupedMessages}
            keyExtractor={(item) => item.id}
            contentContainerStyle={styles.messagesContent}
            onScroll={(event) => { listOffsetRef.current = event.nativeEvent.contentOffset.y; }}
            scrollEventThrottle={16}
            onContentSizeChange={handleMessagesContentSizeChange}
            refreshControl={
              <RefreshControl
                refreshing={isRefreshing}
                onRefresh={async () => {
                  if (!ticket?.id) return;
                  setIsRefreshing(true);
                  await loadMessages(ticket.id);
                  setIsRefreshing(false);
                }}
                colors={[colors.primary[500]]}
                tintColor={colors.primary[500]}
                progressBackgroundColor={colors.secondary[900]}
              />
            }
            ListHeaderComponent={
              <View>
                {hasOlderMessages && (
                  <TouchableOpacity disabled={isLoadingOlderMessages} onPress={loadOlderMessages} style={{ padding: 12, alignItems: 'center' }}>
                    <Text style={{ color: colors.primary[500] }}>{isLoadingOlderMessages ? 'Loading…' : 'Load older messages'}</Text>
                  </TouchableOpacity>
                )}
                {ticket.status === 'Ongoing' && <View style={styles.purposeHeader}>
                  <Text
                    style={[
                      styles.purposeLabel,
                      { color: isDark ? colors.neutral[500] : colors.neutral[400] },
                    ]}
                  >
                    Consultation started{' '}
                    {ticket.session_start && formatTime(ticket.session_start)}
                  </Text>
                  <Text
                    style={[
                      styles.purposeText,
                      { color: isDark ? colors.neutral[300] : colors.neutral[600] },
                    ]}
                  >
                    {ticket.purpose}
                  </Text>
                </View>}
              </View>
            }
            ListEmptyComponent={
              ticket.status === 'Ongoing' ? (
                <View style={styles.emptyMessages}>
                  <Text
                    style={[
                      styles.emptyText,
                      { color: isDark ? colors.neutral[500] : colors.neutral[400] },
                    ]}
                  >
                    No messages yet. Start the conversation!
                  </Text>
                </View>
              ) : null
            }
            ListFooterComponent={
              <TypingIndicator isTyping={isStaffTyping} />
            }
            renderItem={({ item }) => (
              <MessageBubble
                message={item}
                formatTime={formatTime}
                isFirstInGroup={item.isFirstInGroup}
                isLastInGroup={item.isLastInGroup}
              />
            )}
          />

          {/* Input */}
          <ChatInput
            ticketStatus={ticket.status}
            inputValue={inputValue}
            isLoading={isLoading}
            isSocketConnected={isSocketConnected}
            onChangeText={handleInputChange}
            onSend={handleSendMessage}
            onPickImage={handlePickImage}
            onPickFile={handlePickFile}
            pendingAttachment={pendingAttachment}
            uploadLimit={uploadLimit}
            onClearPendingAttachment={() => {
              const stagedFileId = stagedAttachmentRef.current?.fileId;
              stagedAttachmentRef.current = null;
              setPendingAttachment(null);
              if (stagedFileId) unstageFile(stagedFileId).catch(() => {});
            }}
            isUploading={isUploading}
          />

          {/* Close Ticket Confirmation Modal */}
          <ConfirmModal
            isOpen={showCloseModal}
            onClose={() => setShowCloseModal(false)}
            onConfirm={handleCloseTicket}
            title="End Consultation?"
            message="This will close the current health chat session. You can start a new one anytime."
            confirmText="End Session"
            cancelText="Keep Open"
            variant="danger"
          />
        </KeyboardAvoidingView>
      )}
      <ConfirmModal
        isOpen={priorityConfirm !== null}
        onClose={() => setPriorityConfirm(null)}
        onConfirm={() => {
          const action = priorityConfirm;
          setPriorityConfirm(null);
          if (action === 'create') void handleCreateTicket();
          if (action === 'raise') void handleRequestPriority();
        }}
        title={priorityConfirm === 'create' ? 'Send an urgent request?' : 'Request priority review?'}
        message={urgentConfirmation}
        confirmText={priorityConfirm === 'create' ? 'Send Urgent Request' : 'Request Priority'}
        cancelText="Cancel"
        variant="warning"
      />
    </SafeAreaView>
  );
};

// ─── Styles ─────────────────────────────────────────────────────────────────

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  topMenuRow: {
    paddingHorizontal: 16,
    paddingTop: 8,
    marginBottom: 8,
  },
  menuButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  flex1: {
    flex: 1,
  },
  centeredContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  loadingText: {
    fontSize: 14,
    marginTop: 12,
  },
  // Error
  errorBanner: {
    marginHorizontal: 16,
    marginTop: 8,
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
  },
  errorBannerText: {
    fontSize: 13,
  },
  // Messages
  messagesContent: {
    padding: 16,
    paddingBottom: 8,
  },
  purposeHeader: {
    alignItems: 'center',
    marginBottom: 16,
    paddingBottom: 12,
  },
  purposeLabel: {
    fontSize: 11,
    fontWeight: '500',
  },
  purposeText: {
    fontSize: 13,
    fontStyle: 'italic',
    textAlign: 'center',
    marginTop: 4,
  },
  emptyMessages: {
    alignItems: 'center',
    paddingVertical: 40,
  },
  emptyText: {
    fontSize: 14,
  },

  // Session expiry warning banner
  expiryBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginHorizontal: 12,
    marginTop: 8,
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
  },
  expiryTitle: { fontSize: 13, fontWeight: '600' },
  expirySubtitle: { fontSize: 12 },
  extendBtn: {
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 8,
    backgroundColor: colors.accent[500],
    minWidth: 64,
    alignItems: 'center',
  },
  extendBtnText: { color: '#FFFFFF', fontWeight: '600', fontSize: 13 },

  // Previous tickets
  prevTicketsContainer: {
    paddingHorizontal: 16,
    paddingBottom: 16,
  },
  prevTicketsLabel: {
    fontSize: 11,
    fontWeight: '600',
    letterSpacing: 0.8,
    marginBottom: 10,
  },
  prevTicketCard: {
    width: 180,
    borderRadius: 12,
    padding: 12,
    marginRight: 10,
    gap: 6,
    borderWidth: 1,
  },
  prevTicketCardSelected: {
    borderWidth: 1.5,
  },
  prevTicketBadge: {
    alignSelf: 'flex-start',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
  },
  prevTicketStatus: { fontSize: 11, fontWeight: '700' },
  prevTicketPurpose: { fontSize: 13, lineHeight: 18 },
  prevTicketDate: { fontSize: 11 },
  prevTicketHint: { fontSize: 10, fontWeight: '600', marginTop: 2 },
});

export default HealthChatScreen;
