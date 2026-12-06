import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Keyboard,
  LayoutAnimation,
  Linking,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
  type ScrollViewInstance,
  type ViewInstance,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { DEMO } from '@/lib/demo';
import { CardHeader } from '@/components/card-header';
import { ThemedText } from '@/components/themed-text';
import { MaxContentWidth, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { aiErrorMessage, hasAiKey } from '@/lib/ai';
import {
  ask,
  clearConversation,
  dropUnanswered,
  loadConversation,
  sourcesOf,
  textOf,
  type Conversation,
} from '@/lib/chat';
import { Settings } from '@/lib/settings';
import { formatTime } from '@/lib/uv';

const STARTERS = [
  'What tends to come before my flares?',
  'How is my sleep affecting how I feel?',
  'How are my labs trending?',
  'Summarize the last 3 months for my rheumatologist',
  'What should I ask at my next appointment?',
  'What foods are generally recommended for lupus?',
];

/**
 * Extra space to keep the input clear of the tab bar, on top of the bottom safe-area inset.
 * Tuned on iPhone (floating tab bar): this leaves a small gap right above the tabs.
 */
const TAB_BAR_CLEARANCE = Platform.select({ ios: 10, android: 72, default: 0 });

/** The Ask chat, shown in the Learn tab. */
export function AskView() {
  const theme = useTheme();
  const [convo, setConvo] = useState<Conversation | null>(null);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const scroll = useRef<ScrollViewInstance>(null);
  const insets = useSafeAreaInsets();
  const [keyboardUp, setKeyboardUp] = useState(false);
  /** How much of this screen the keyboard covers, measured on screen, so the input sits above it. */
  const [keyboardCover, setKeyboardCover] = useState(0);
  const container = useRef<ViewInstance>(null);

  // While typing, the keyboard covers the tab bar, so the input can sit right on top of it.
  // The overlap is measured against where this view really ends on screen: this screen sits
  // below the Ask/News/Library switcher, which threw off the built-in keyboard handling.
  useEffect(() => {
    const show = Keyboard.addListener(Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow', (e) => {
      setKeyboardUp(true);
      const keyboardTop = e.endCoordinates.screenY;
      const animate = () => {
        if (Platform.OS === 'ios') {
          LayoutAnimation.configureNext({
            duration: e.duration || 250,
            update: { type: LayoutAnimation.Types.keyboard },
          });
        }
      };
      if (!container.current) return;
      container.current.measureInWindow((_x, y, _w, h) => {
        animate();
        setKeyboardCover(Math.max(0, y + h - keyboardTop));
        // Keep the latest messages in view above the input.
        setTimeout(() => scroll.current?.scrollToEnd({ animated: true }), 50);
      });
    });
    const hide = Keyboard.addListener(Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide', (e) => {
      if (Platform.OS === 'ios') {
        LayoutAnimation.configureNext({
          duration: e.duration || 250,
          update: { type: LayoutAnimation.Types.keyboard },
        });
      }
      setKeyboardUp(false);
      setKeyboardCover(0);
    });
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);
  const inputBottom = keyboardUp ? Spacing.two : insets.bottom + TAB_BAR_CLEARANCE;

  useFocusEffect(
    useCallback(() => {
      loadConversation().then(setConvo);
    }, []),
  );

  const send = async (text: string) => {
    const question = text.trim();
    if (!question || sending) return;
    Keyboard.dismiss();
    setDraft('');
    setSending(true);
    // Show the question immediately.
    setConvo((c) =>
      c
        ? {
            ...c,
            messages: [...c.messages, { role: 'user', content: question, at: Date.now() }],
          }
        : {
            id: 'pending',
            startedAt: Date.now(),
            context: '',
            messages: [{ role: 'user', content: question, at: Date.now() }],
          },
    );
    setTimeout(() => scroll.current?.scrollToEnd({ animated: true }), 50);
    try {
      const current = await loadConversation();
      const updated = await ask(question, current);
      setConvo(updated);
    } catch (e) {
      const saved = await loadConversation();
      setConvo(saved ? await dropUnanswered(saved) : null);
      setDraft(question);
      Alert.alert("Couldn't get an answer", aiErrorMessage(e));
    } finally {
      setSending(false);
      setTimeout(() => scroll.current?.scrollToEnd({ animated: true }), 50);
    }
  };

  const newChat = () => {
    if (!convo?.messages.length) return;
    const reset = async () => {
      await clearConversation();
      setConvo(null);
    };
    if (Platform.OS === 'web') return reset();
    Alert.alert(
      'Start a new chat?',
      'This clears the current conversation. Your next question will use your latest data.',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'New chat', onPress: reset },
      ],
    );
  };

  const messages = convo?.messages ?? [];

  return (
    <View ref={container} style={styles.safe}>
      <View style={[styles.flex, { paddingBottom: keyboardCover }]}>
        <View style={styles.header}>
          <ThemedText type="subtitle">Ask MyLupus</ThemedText>
          {messages.length > 0 && (
            <Pressable
              onPress={newChat}
              hitSlop={10}
              style={[styles.newChat, { backgroundColor: theme.backgroundSelected }]}>
              <ThemedText type="button" style={{ color: theme.accent }}>
                New chat
              </ThemedText>
            </Pressable>
          )}
        </View>

        <ScrollView
          ref={scroll}
          style={styles.flex}
          contentContainerStyle={styles.scroll}
          keyboardShouldPersistTaps="handled"
          // Swipe down on the conversation to put the keyboard away.
          keyboardDismissMode={Platform.OS === 'ios' ? 'interactive' : 'on-drag'}
          onContentSizeChange={() => scroll.current?.scrollToEnd({ animated: false })}>
          <View style={styles.inner}>
            {!hasAiKey && !DEMO ? (
              <View style={[styles.card, { backgroundColor: theme.backgroundElement }]}>
                <ThemedText type="smallBold">Claude API key needed</ThemedText>
                <ThemedText type="small" themeColor="textSecondary">
                  Add EXPO_PUBLIC_ANTHROPIC_API_KEY to the .env.local file on your laptop, then restart the app with
                  --clear.
                </ThemedText>
              </View>
            ) : messages.length === 0 ? (
              <>
                <View style={[styles.card, { backgroundColor: theme.backgroundElement }]}>
                  <ThemedText>
                    Hi{Settings.name ? ` ${Settings.name}` : ''}. Ask me anything about your logged history: symptoms,
                    sleep, meals, flares, medications, labs, and UV.
                  </ThemedText>
                  <ThemedText type="small" themeColor="textSecondary">
                    I look for patterns in your own data and can search reputable medical sources for general questions.
                    I can&apos;t diagnose or change your treatment. Each question uses a little API credit (about 1–3¢,
                    a few cents more when I search the web).
                  </ThemedText>
                </View>
                {DEMO && (
                  <ThemedText type="small" themeColor="textSecondary">
                    Demo: answers are pre-written examples based on the sample data. In the full app, Claude answers
                    from your own history.
                  </ThemedText>
                )}
                <CardHeader icon="bubble.left.and.bubble.right.fill" title="TRY ASKING" />
                {STARTERS.map((q) => (
                  <Pressable
                    key={q}
                    onPress={() => send(q)}
                    style={({ pressed }) => [
                      styles.starter,
                      {
                        borderColor: theme.backgroundSelected,
                        backgroundColor: theme.backgroundElement,
                        opacity: pressed ? 0.6 : 1,
                      },
                    ]}>
                    <ThemedText type="small">{q}</ThemedText>
                  </Pressable>
                ))}
              </>
            ) : (
              <>
                {convo?.startedAt && convo.id !== 'pending' ? (
                  <ThemedText type="small" themeColor="textSecondary" style={styles.center}>
                    Using your data as of {formatTime(new Date(convo.startedAt))}. Tap New chat to include newer
                    entries.
                  </ThemedText>
                ) : null}
                {messages.map((m, i) => {
                  const mine = m.role === 'user';
                  const text = textOf(m);
                  if (!text) return null;
                  const sources = sourcesOf(m);
                  return (
                    <View
                      key={i}
                      style={[
                        styles.bubble,
                        mine
                          ? [styles.mine, { backgroundColor: theme.accentFill }]
                          : [styles.theirs, { backgroundColor: theme.backgroundElement }],
                      ]}>
                      <ThemedText selectable style={mine ? { color: theme.onAccent } : undefined}>
                        {text}
                      </ThemedText>
                      {sources.length > 0 && (
                        <View style={[styles.sources, { borderColor: theme.backgroundSelected }]}>
                          <ThemedText type="smallBold" themeColor="textSecondary">
                            SOURCES
                          </ThemedText>
                          {sources.map((src, j) => (
                            <Pressable key={src.url} onPress={() => Linking.openURL(src.url)} hitSlop={4}>
                              <ThemedText type="small" style={{ color: theme.accent }} numberOfLines={2}>
                                {j + 1}. {src.title}
                              </ThemedText>
                            </Pressable>
                          ))}
                        </View>
                      )}
                    </View>
                  );
                })}
                {sending && (
                  <View
                    style={[
                      styles.bubble,
                      styles.theirs,
                      styles.thinking,
                      { backgroundColor: theme.backgroundElement },
                    ]}>
                    <ActivityIndicator size="small" />
                    <ThemedText type="small" themeColor="textSecondary">
                      Thinking…
                    </ThemedText>
                  </View>
                )}
              </>
            )}
          </View>
        </ScrollView>

        {(hasAiKey || DEMO) && (
          <View
            style={[
              styles.inputBar,
              {
                borderColor: theme.backgroundSelected,
                backgroundColor: theme.background,
                paddingBottom: inputBottom,
              },
            ]}>
            {keyboardUp && (
              <Pressable
                onPress={() => Keyboard.dismiss()}
                accessibilityLabel="Hide keyboard"
                hitSlop={6}
                style={[styles.hide, { backgroundColor: theme.backgroundSelected }]}>
                <ThemedText type="smallBold" style={{ color: theme.accent, fontSize: 18, lineHeight: 20 }}>
                  ⌄
                </ThemedText>
              </Pressable>
            )}
            <TextInput
              value={draft}
              onChangeText={setDraft}
              placeholder="Ask about your history…"
              placeholderTextColor={theme.textSecondary}
              multiline
              style={[styles.input, { color: theme.text, backgroundColor: theme.backgroundElement }]}
            />
            <Pressable
              onPress={() => send(draft)}
              disabled={!draft.trim() || sending}
              style={[
                styles.send,
                {
                  backgroundColor: theme.accentFill,
                  opacity: !draft.trim() || sending ? 0.4 : 1,
                },
              ]}>
              <ThemedText type="button" style={{ color: theme.onAccent }}>
                Send
              </ThemedText>
            </Pressable>
          </View>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  flex: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Spacing.three,
    paddingTop: Spacing.one,
    paddingBottom: Spacing.two,
  },
  newChat: {
    paddingVertical: Spacing.one + 2,
    paddingHorizontal: Spacing.three,
    borderRadius: 999,
  },
  scroll: {
    paddingHorizontal: Spacing.three,
    paddingBottom: Spacing.four,
    alignItems: 'center',
  },
  inner: { width: '100%', maxWidth: MaxContentWidth, gap: Spacing.three },
  card: { borderRadius: 20, padding: Spacing.three, gap: Spacing.two },
  starter: {
    borderWidth: 1,
    borderRadius: 14,
    paddingVertical: Spacing.two + 2,
    paddingHorizontal: Spacing.three,
  },
  center: { textAlign: 'center' },
  bubble: {
    borderRadius: 18,
    paddingVertical: Spacing.two + 2,
    paddingHorizontal: Spacing.three,
    maxWidth: '88%',
  },
  mine: { alignSelf: 'flex-end', borderBottomRightRadius: 6 },
  theirs: { alignSelf: 'flex-start', borderBottomLeftRadius: 6 },
  thinking: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  sources: {
    borderTopWidth: 1,
    marginTop: Spacing.two,
    paddingTop: Spacing.two,
    gap: Spacing.one,
  },
  inputBar: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: Spacing.two,
    paddingHorizontal: Spacing.three,
    paddingTop: Spacing.two,
    borderTopWidth: 1,
  },
  input: {
    flex: 1,
    maxHeight: 120,
    borderRadius: 18,
    paddingHorizontal: Spacing.three,
    paddingTop: Spacing.two + 2,
    paddingBottom: Spacing.two + 2,
    fontSize: 16,
  },
  hide: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  send: {
    borderRadius: 18,
    paddingVertical: Spacing.two + 2,
    paddingHorizontal: Spacing.three,
  },
});
