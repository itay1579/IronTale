import 'react-native-url-polyfill/auto';
import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator, AppState, KeyboardAvoidingView, Linking, Platform,
  Pressable, ScrollView, StatusBar, StyleSheet, Text, TextInput, View,
} from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import * as SecureStore from 'expo-secure-store';
import { createClient } from '@supabase/supabase-js';

const PROJECT_URL = 'https://vwruwcxjjjfeaaiydxuy.supabase.co';
const PUBLISHABLE_KEY = 'sb_publishable_zjuEY5QrOq_xZAw_-vwzjA_y8J9H1Yi';
const ACCOUNT_URL = 'https://itay1579.github.io/IronTale/account.html';
const h = React.createElement;
const secureOptions = { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY };

function createSecureStorage(native) {
  const limit = 64;
  const chunkSize = 450;
  let queue = Promise.resolve();
  function serialize(work) {
    const next = queue.then(work);
    queue = next.catch(() => {});
    return next;
  }
  const read = key => native.getItemAsync(key, secureOptions);
  const write = (key, value) => native.setItemAsync(key, value, secureOptions);
  const remove = key => native.deleteItemAsync(key, secureOptions);
  const prefix = key => 'irontale.' + key;
  function parseCount(value) {
    if (value === null) return 0;
    if (!/^\d+$/.test(value) || Number(value) < 1 || Number(value) > limit)
      throw new Error('Invalid protected session storage.');
    return Number(value);
  }
  async function active(base) {
    const slot = await read(base + '.active');
    if (slot !== null && slot !== 'a' && slot !== 'b') throw new Error('Invalid protected session pointer.');
    return slot;
  }
  async function wipe(base, slot) {
    const root = base + '.' + slot;
    const count = parseCount(await read(root + '.count'));
    for (let i = 0; i < count; i++) await remove(root + '.' + i);
    await remove(root + '.count');
  }
  return {
    getItem(key) {
      return serialize(async () => {
        const base = prefix(key), slot = await active(base);
        if (!slot) return null;
        const root = base + '.' + slot;
        const count = parseCount(await read(root + '.count'));
        if (!count) throw new Error('Incomplete protected session.');
        const parts = [];
        for (let i = 0; i < count; i++) {
          const part = await read(root + '.' + i);
          if (part === null) throw new Error('Incomplete protected session.');
          parts.push(part);
        }
        return parts.join('');
      });
    },
    setItem(key, value) {
      return serialize(async () => {
        const base = prefix(key), old = await active(base);
        const slot = old === 'a' ? 'b' : 'a', root = base + '.' + slot;
        const chars = Array.from(value), chunks = [];
        for (let i = 0; i < chars.length; i += chunkSize) chunks.push(chars.slice(i, i + chunkSize).join(''));
        if (!chunks.length) chunks.push('');
        if (chunks.length > limit) throw new Error('Protected session is too large.');
        await wipe(base, slot);
        try {
          await write(root + '.count', String(chunks.length));
          for (let i = 0; i < chunks.length; i++) await write(root + '.' + i, chunks[i]);
          await write(base + '.active', slot);
        } catch (error) {
          try { if (await active(base) !== slot) await wipe(base, slot); } catch {}
          throw error;
        }
        if (old) { try { await wipe(base, old); } catch {} }
      });
    },
    removeItem(key) {
      return serialize(async () => {
        const base = prefix(key);
        await remove(base + '.active');
        await wipe(base, 'a');
        await wipe(base, 'b');
      });
    },
  };
}

const supabase = createClient(PROJECT_URL, PUBLISHABLE_KEY, {
  auth: {
    storage: createSecureStorage(SecureStore),
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: false,
  },
});

const ATTRS = [
  ['strength', 'STR'], ['agility', 'AGI'], ['endurance', 'END'],
  ['intelligence', 'INT'], ['vitality', 'VIT'],
];
const CLASSES = {
  Warrior: { stats: [8, 5, 7, 3, 7], detail: 'Melee offense' },
  Assassin: { stats: [5, 10, 5, 5, 5], detail: 'Speed & precision' },
  Mage: { stats: [3, 4, 5, 12, 6], detail: 'Arcane power' },
  Ranger: { stats: [5, 8, 8, 4, 5], detail: 'Range & mobility' },
  Guardian: { stats: [6, 3, 8, 3, 10], detail: 'Defense & survival' },
  Adventurer: { stats: [6, 6, 6, 6, 6], detail: 'Balanced growth' },
};
const abilityRanks = ['—', 'I', 'II', 'III', 'IV', 'V'];
const colors = {
  bg: '#0D1018', card: '#171D29', edge: '#354055', text: '#F5F1E8',
  muted: '#AAB6CB', gold: '#F1C27A', green: '#92DDB4', red: '#FFADA8',
};
const resourceColors = ['#E98C8F', '#DDBC7F', '#83B4E7', '#84CCBA', '#B6A4DF'];
const num = value => value !== null && value !== undefined && Number.isFinite(Number(value))
  ? Number(value).toLocaleString('en-US') : '—';
function result(response) { if (response.error) throw response.error; return response.data; }
function wellnessValid(w) {
  return w && typeof w.recovery_mode === 'boolean' && typeof w.fitness_rewards_enabled === 'boolean';
}
function errorMessage(error, fallback) {
  const code = error?.code;
  if (code === 'invalid_credentials') return 'Incorrect email or password.';
  if (code === 'email_not_confirmed') return 'Please verify your email using the link in your inbox.';
  if (code === 'over_request_rate_limit' || error?.status === 429) return 'Too many requests. Please wait and try again.';
  return fallback;
}

function Txt({ children, style, ...props }) {
  return h(Text, { ...props, style: [styles.text, style] }, children);
}
function Muted({ children, style }) { return h(Txt, { style: [styles.muted, style] }, children); }
function Button({ label, onPress, disabled = false, kind = 'primary' }) {
  const primary = kind === 'primary';
  return h(Pressable, {
    accessibilityRole: 'button', accessibilityState: { disabled },
    disabled, onPress,
    style: ({ pressed }) => [
      styles.button, primary ? styles.buttonPrimary : styles.buttonSecondary,
      (disabled || pressed) && { opacity: 0.55 },
    ],
  }, h(Txt, { style: [styles.buttonLabel, primary && { color: '#261D11' }] }, label));
}
function Panel({ title, children }) {
  return h(View, { style: styles.panel },
    title ? h(Txt, { style: styles.heading }, title) : null, children);
}
function Notice({ message, success }) {
  return message ? h(Txt, {
    accessibilityRole: 'alert', accessibilityLiveRegion: 'polite',
    style: [styles.notice, success && styles.noticeSuccess],
  }, message) : null;
}
function Field({ label, ...props }) {
  return h(View, { style: styles.field },
    h(Txt, { style: styles.label }, label),
    h(TextInput, { ...props, accessibilityLabel: label, style: styles.input,
      placeholderTextColor: '#7F8DA4', selectionColor: colors.gold }));
}
function Stats({ entries, includeXp }) {
  return h(View, { style: styles.stats }, entries.map((entry, i) =>
    h(View, { key: ATTRS[i][0], style: styles.stat },
      h(Muted, { style: styles.tiny }, ATTRS[i][1]),
      h(Txt, { style: styles.statNumber }, num(entry.value)),
      includeXp ? h(Muted, { style: styles.tiny }, num(entry.xp) + ' XP') : null)));
}
function ResourceBars({ data }) {
  return h(View, { style: styles.stack }, ['hp', 'ap', 'mp', 'pp', 'sp'].map((key, i) => {
    const current = Number(data[key]), max = Number(data['max_' + key]);
    const fraction = Number.isFinite(current) && max > 0 ? Math.min(1, Math.max(0, current / max)) : 0;
    return h(View, { key, style: styles.resourceRow, accessible: true,
      accessibilityLabel: key.toUpperCase() + ' ' + num(current) + ' of ' + num(max) },
      h(Txt, { style: styles.resourceLabel }, key.toUpperCase()),
      h(View, { style: styles.bar }, h(View, { style: [styles.barFill,
        { width: (fraction * 100) + '%', backgroundColor: resourceColors[i] }] })),
      h(Muted, { style: styles.resourceValue }, num(current) + ' / ' + num(max)));
  }));
}

async function fetchCharacter(owner) {
  const hero = result(await supabase.from('characters')
    .select('id,name,class,race,level,xp,gold,campaign_day,campaign_minutes')
    .eq('user_id', owner).maybeSingle());
  if (!hero) return { owner, hero: null };
  const [attrs, resources, abilities, events, wellness] = await Promise.all([
    supabase.from('character_attributes').select('*').eq('character_id', hero.id).single(),
    supabase.from('character_resources').select('*').eq('character_id', hero.id).single(),
    supabase.from('character_abilities')
      .select('rank,mastery_xp,times_used,abilities(name,description,category,rarity)')
      .eq('character_id', hero.id),
    supabase.from('progression_events')
      .select('source,activity_type,xp_awarded,created_at').eq('character_id', hero.id)
      .order('created_at', { ascending: false }).limit(20),
    supabase.rpc('get_irontale_wellness').then(r => r.error ? null : r.data).catch(() => null),
  ]);
  const settings = wellnessValid(wellness) ? wellness : null;
  return { owner, hero, attrs: result(attrs), resources: result(resources),
    abilities: result(abilities) || [], events: result(events) || [], wellness: settings };
}
function campaignTime(hero) {
  const minutes = Number(hero.campaign_minutes);
  if (!Number.isFinite(minutes)) return '—';
  const hour = String(Math.floor(minutes / 60) % 24).padStart(2, '0');
  return 'Day ' + num(hero.campaign_day) + ' · ' + hour + ':' + String(minutes % 60).padStart(2, '0');
}

function Dashboard({ data, busy, onRecovery, onRefresh }) {
  const { hero, attrs, resources, abilities, events, wellness } = data;
  return h(View, { style: styles.stack },
    h(View, { style: styles.hero },
      h(View, { style: styles.rowBetween },
        h(View, { style: styles.flex },
          h(Txt, { style: styles.eyebrow }, hero.race + ' · ' + hero.class),
          h(Txt, { style: styles.heroName }, hero.name)),
        h(Txt, { style: styles.level }, 'Lv. ' + num(hero.level))),
      h(View, { style: styles.metrics },
        h(View, { style: styles.flex }, h(Muted, null, 'Character XP'), h(Txt, { style: styles.metricValue }, num(hero.xp))),
        h(View, { style: styles.flex }, h(Muted, null, 'Gold'), h(Txt, { style: styles.metricValue }, num(hero.gold)))),
      h(Muted, null, campaignTime(hero))),
    h(Panel, { title: 'Attributes' }, h(Stats, {
      entries: ATTRS.map(([key]) => ({ value: attrs[key], xp: attrs[key + '_xp'] })), includeXp: true })),
    h(Panel, { title: 'Resources' }, h(ResourceBars, { data: resources })),
    h(Panel, { title: 'Recovery & training' },
      h(Txt, { style: styles.recoveryTitle }, wellness
        ? wellness.recovery_mode ? 'Recovery mode active' : 'Recovery available'
        : 'Recovery settings unavailable'),
      h(Muted, null, wellness?.recovery_mode
        ? 'Fitness rewards are paused. Rest for as long as you need; your existing progress and adventures are unaffected.'
        : 'Rest is always allowed. Exercising is optional, and missing a day never removes character progress.'),
      h(Muted, null, wellness?.fitness_rewards_enabled
        ? 'Verified activities are subject to the server’s safety limits.'
        : 'Fitness XP is not enabled in this prototype.'),
      wellness ? h(Button, { kind: 'secondary', disabled: busy, onPress: onRecovery,
        label: wellness.recovery_mode ? 'End recovery mode' : 'Activate recovery mode' })
        : h(Muted, null, 'Refresh your character to retry loading recovery settings.')),
    h(Panel, { title: 'Spellbook & skills' },
      abilities.length ? abilities.map((entry, i) =>
        h(View, { key: i, style: styles.entry },
          h(Txt, { style: styles.entryTitle }, (entry.abilities?.name || 'Unknown ability') + ' · Rank ' + (abilityRanks[entry.rank] || num(entry.rank))),
          h(Muted, null, entry.abilities?.description || entry.abilities?.category || 'Ability'),
          h(Muted, null, num(entry.mastery_xp) + ' mastery XP · ' + num(entry.times_used) + ' uses')))
        : h(Muted, null, 'No abilities learned yet.')),
    h(Panel, { title: 'Verified progression' },
      events.length ? events.map((event, i) =>
        h(View, { key: i, style: styles.entry },
          h(Txt, { style: styles.entryTitle }, String(event.activity_type).replaceAll('_', ' ') + ' · +' + num(event.xp_awarded) + ' XP'),
          h(Muted, null, event.source === 'real_life' ? 'Verified real-world activity' : 'In-game progression')))
        : h(Muted, null, 'No verified progression recorded yet.')),
    h(Button, { label: 'Refresh character data', kind: 'secondary', disabled: busy, onPress: onRefresh }));
}

function Hall() {
  const [ready, setReady] = useState(false);
  const [owner, setOwner] = useState(null);
  const [snapshot, setSnapshot] = useState(null);
  const [loading, setLoading] = useState(false);
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState('');
  const [success, setSuccess] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [startingClass, setStartingClass] = useState('Warrior');
  const ownerRef = useRef(null);
  const requestRef = useRef(0);
  const actionRef = useRef(false);
  const mounted = useRef(false);

  function clearNotice() { setMessage(''); setSuccess(false); }
  function report(message, ok = false) { setMessage(message); setSuccess(ok); }

  useEffect(() => {
    mounted.current = true;
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      if (!mounted.current) return;
      const next = session?.user?.id || null;
      if (ownerRef.current !== next) {
        requestRef.current++;
        ownerRef.current = next;
        setSnapshot(null);
        setLoading(Boolean(next));
        setName('');
        setStartingClass('Warrior');
        setPassword('');
        setEmail('');
        clearNotice();
        setOwner(next);
      }
      setReady(true);
    });
    const updateRefresh = state => {
      if (state === 'active') supabase.auth.startAutoRefresh();
      else supabase.auth.stopAutoRefresh();
    };
    const listener = AppState.addEventListener('change', updateRefresh);
    if (AppState.currentState) updateRefresh(AppState.currentState);
    return () => {
      mounted.current = false;
      requestRef.current++;
      subscription.unsubscribe();
      listener.remove();
      supabase.auth.stopAutoRefresh();
    };
  }, []);

  async function reload(userId) {
    if (!userId || ownerRef.current !== userId) return;
    const ticket = ++requestRef.current;
    const current = () => mounted.current && ownerRef.current === userId && requestRef.current === ticket;
    setLoading(true);
    clearNotice();
    try {
      const data = await fetchCharacter(userId);
      if (current()) setSnapshot(data);
    } catch {
      if (current()) {
        setSnapshot(null);
        report('Could not load your character. Check your connection and try again.');
      }
    } finally { if (current()) setLoading(false); }
  }
  useEffect(() => { if (owner) reload(owner); }, [owner]);

  async function act(work, fallback) {
    if (actionRef.current) return;
    actionRef.current = true;
    setPending(true);
    clearNotice();
    const before = ownerRef.current;
    try { await work(); }
    catch (error) {
      if (mounted.current && before === ownerRef.current)
        report(errorMessage(error, fallback));
    } finally {
      actionRef.current = false;
      if (mounted.current) setPending(false);
    }
  }
  function signIn() {
    const address = email.trim();
    if (!address || !password) { report('Enter your email and password.'); return; }
    act(async () => {
      result(await supabase.auth.signInWithPassword({ email: address, password }));
      if (mounted.current) setPassword('');
    }, 'Sign-in failed. Check your credentials and connection, then try again.');
  }
  function signOut() {
    act(async () => {
      result(await supabase.auth.signOut({ scope: 'local' }));
    }, 'Could not sign out. Please try again.');
  }
  function createCharacter() {
    const trimmed = name.trim(), userId = ownerRef.current;
    if (!userId || trimmed.length < 2 || trimmed.length > 30 || !CLASSES[startingClass]) {
      report('Enter a character name of 2–30 characters and choose a class.');
      return;
    }
    act(async () => {
      const response = await supabase.rpc('create_irontale_character', { p_name: trimmed, p_class: startingClass });
      if (response.error && !/character already exists/i.test(response.error.message || '')) throw response.error;
      if (ownerRef.current === userId) await reload(userId);
    }, 'Character creation failed. Check the name and try again.');
  }
  function toggleRecovery() {
    const userId = ownerRef.current;
    if (!userId || snapshot?.owner !== userId || !wellnessValid(snapshot.wellness) || loading) return;
    const pause = !snapshot.wellness.recovery_mode;
    act(async () => {
      const next = result(await supabase.rpc('set_irontale_recovery', { p_pause: pause }));
      if (!wellnessValid(next)) throw new Error('Invalid recovery response');
      if (mounted.current && ownerRef.current === userId) {
        setSnapshot(old => old?.owner === userId ? { ...old, wellness: next } : old);
        report(next.recovery_mode ? 'Recovery mode saved.' : 'Recovery preference saved. Exercise is always optional.', true);
      }
    }, 'Could not change recovery settings. Refresh your character to check the current setting.');
  }
  async function openAccount() {
    try { await Linking.openURL(ACCOUNT_URL); }
    catch { report('Could not open the account website.'); }
  }

  const busy = pending || loading;
  const data = snapshot?.owner === owner ? snapshot : null;
  let body;
  if (!ready) {
    body = h(View, { style: styles.centerPanel },
      h(ActivityIndicator, { color: colors.gold, size: 'large' }),
      h(Muted, null, 'Opening the Adventurer’s Hall…'));
  } else if (!owner) {
    body = h(View, { style: styles.stack },
      h(Txt, { style: styles.heroName }, 'Forge your legend.'),
      h(Muted, null, 'Sign in with your existing IronTale account.'),
      h(Panel, { title: 'Welcome back' },
        h(Field, { label: 'Email', value: email, onChangeText: setEmail, editable: !pending,
          keyboardType: 'email-address', autoCapitalize: 'none', autoCorrect: false, autoComplete: 'email',
          textContentType: 'username', maxLength: 254, placeholder: 'you@example.com' }),
        h(Field, { label: 'Password', value: password, onChangeText: setPassword, editable: !pending,
          secureTextEntry: true, autoCapitalize: 'none', autoCorrect: false, autoComplete: 'current-password',
          textContentType: 'password', maxLength: 128, placeholder: 'Your password' }),
        h(Button, { label: pending ? 'Signing in…' : 'Sign in', disabled: pending, onPress: signIn }),
        h(Button, { label: 'Create account or reset password', kind: 'secondary', disabled: pending, onPress: openAccount }),
        h(Muted, null, 'Registration and email recovery are handled on the existing website during this prototype.')));
  } else if (!data && loading) {
    body = h(View, { style: styles.centerPanel },
      h(ActivityIndicator, { color: colors.gold, size: 'large' }), h(Muted, null, 'Loading your character…'));
  } else if (!data) {
    body = h(Panel, { title: 'Character unavailable' },
      h(Button, { label: 'Try again', disabled: busy, onPress: () => reload(owner) }));
  } else if (!data.hero) {
    body = h(View, { style: styles.stack },
      h(Txt, { style: styles.heroName }, 'Create your adventurer'),
      h(Muted, null, 'Choose your starting specialization. Every class starts with 30 attribute points.'),
      h(Panel, { title: 'Character creation' },
        h(Field, { label: 'Character name', value: name, onChangeText: setName,
          editable: !busy, maxLength: 30, autoCorrect: false, placeholder: 'Your hero’s name' }),
        h(Txt, { style: styles.label }, 'Starting class'),
        h(View, { style: styles.classGrid }, Object.entries(CLASSES).map(([label, definition]) =>
          h(Pressable, { key: label, onPress: () => setStartingClass(label), disabled: busy,
            accessibilityRole: 'radio', accessibilityState: { checked: startingClass === label, disabled: busy },
            style: [styles.classCard, startingClass === label && styles.classSelected] },
            h(Txt, { style: styles.entryTitle }, label), h(Muted, { style: styles.tiny }, definition.detail)))),
        h(Stats, { entries: CLASSES[startingClass].stats.map(value => ({ value })) }),
        h(Muted, null, 'Starting race: Human. One character per account during the prototype.'),
        h(Button, { label: pending ? 'Creating…' : 'Create character', onPress: createCharacter, disabled: busy })));
  } else {
    body = h(Dashboard, { data, busy, onRecovery: toggleRecovery, onRefresh: () => reload(owner) });
  }

  return h(SafeAreaView, { style: styles.safe },
    h(StatusBar, { barStyle: 'light-content' }),
    h(View, { style: styles.header },
      h(Txt, { style: styles.brand }, 'Iron', h(Txt, { style: { color: colors.gold } }, 'Tale')),
      owner ? h(Pressable, { onPress: signOut, disabled: pending, accessibilityRole: 'button',
        accessibilityState: { disabled: pending }, style: styles.signout },
        h(Txt, { style: { color: colors.gold, fontWeight: '600' } }, 'Sign out')) : null),
    h(KeyboardAvoidingView, { style: styles.flex, behavior: Platform.OS === 'ios' ? 'padding' : undefined },
      h(ScrollView, { keyboardShouldPersistTaps: 'handled', contentContainerStyle: styles.content },
        h(Notice, { message, success }),
        body,
        h(Muted, { style: styles.footer }, 'IronTale · Private mobile prototype'))));
}

export default function App() {
  return h(SafeAreaProvider, null, h(Hall));
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  flex: { flex: 1 },
  header: { minHeight: 64, paddingHorizontal: 20, flexDirection: 'row', alignItems: 'center',
    justifyContent: 'space-between', borderBottomWidth: 1, borderBottomColor: colors.edge },
  brand: { fontSize: 30, fontWeight: '800', letterSpacing: -1 },
  signout: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 8 },
  content: { padding: 18, gap: 16, paddingBottom: 32 },
  text: { color: colors.text, fontSize: 16, lineHeight: 23 },
  muted: { color: colors.muted, fontSize: 14, lineHeight: 21 },
  tiny: { fontSize: 11, lineHeight: 15 },
  heading: { fontSize: 23, lineHeight: 29, fontWeight: '700' },
  hero: { backgroundColor: '#28221E', borderColor: '#786044', borderWidth: 1,
    borderRadius: 18, padding: 20, gap: 14 },
  heroName: { fontSize: 34, lineHeight: 40, fontWeight: '800', letterSpacing: -1 },
  eyebrow: { color: colors.gold, fontSize: 13, fontWeight: '700', lineHeight: 19 },
  level: { color: colors.gold, borderWidth: 1, borderColor: '#786044', borderRadius: 8,
    paddingHorizontal: 10, paddingVertical: 6, fontWeight: '700' },
  metrics: { flexDirection: 'row', gap: 18 },
  metricValue: { fontSize: 25, lineHeight: 32, fontWeight: '700' },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 10 },
  panel: { backgroundColor: colors.card, borderColor: colors.edge, borderWidth: 1,
    borderRadius: 15, padding: 17, gap: 13 },
  stack: { gap: 14 },
  centerPanel: { paddingVertical: 45, alignItems: 'center', gap: 16 },
  button: { borderWidth: 1, borderRadius: 10, minHeight: 48, paddingVertical: 13,
    paddingHorizontal: 15, alignItems: 'center', justifyContent: 'center' },
  buttonPrimary: { backgroundColor: colors.gold, borderColor: colors.gold },
  buttonSecondary: { backgroundColor: '#202838', borderColor: colors.edge },
  buttonLabel: { fontSize: 15, lineHeight: 20, fontWeight: '700', textAlign: 'center' },
  field: { gap: 6 },
  label: { fontSize: 14, fontWeight: '700' },
  input: { backgroundColor: '#101620', borderWidth: 1, borderColor: colors.edge,
    borderRadius: 9, color: colors.text, padding: 13, minHeight: 50, fontSize: 16 },
  stats: { flexDirection: 'row', flexWrap: 'wrap', gap: 7 },
  stat: { flexGrow: 1, flexBasis: '17%', minWidth: 48, backgroundColor: '#101620', borderWidth: 1,
    borderColor: colors.edge, borderRadius: 9, alignItems: 'center', paddingVertical: 10, paddingHorizontal: 3, gap: 2 },
  statNumber: { color: colors.gold, fontSize: 22, lineHeight: 29, fontWeight: '700' },
  resourceRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  resourceLabel: { width: 28, fontSize: 13, fontWeight: '700' },
  resourceValue: { minWidth: 73, textAlign: 'right', fontSize: 12 },
  bar: { flex: 1, height: 8, borderRadius: 8, backgroundColor: '#364051', overflow: 'hidden' },
  barFill: { height: '100%', borderRadius: 8 },
  recoveryTitle: { fontWeight: '700', color: colors.green, fontSize: 16 },
  entry: { gap: 4, paddingBottom: 12, borderBottomWidth: 1, borderColor: colors.edge },
  entryTitle: { fontWeight: '700', fontSize: 15 },
  classGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  classCard: { flexBasis: '47%', flexGrow: 1, padding: 12, gap: 4, borderWidth: 1,
    borderColor: colors.edge, borderRadius: 9, backgroundColor: '#101620' },
  classSelected: { borderColor: colors.gold, backgroundColor: '#31291F' },
  notice: { color: colors.red, backgroundColor: '#30232B', borderRadius: 9, padding: 13, fontSize: 14 },
  noticeSuccess: { color: colors.green, backgroundColor: '#1C302A' },
  footer: { textAlign: 'center', fontSize: 12, paddingTop: 7 },
});
