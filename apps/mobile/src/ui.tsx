import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { Currency } from '@tichsan/types';
import { editMoneyInput, formatMoneyInput, moneyEditEnd, moneyInputCaret } from '@tichsan/utils';
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, TextInput, View, type TextInputProps } from 'react-native';

export const color = { bg: '#f3f7f6', paper: '#ffffff', ink: '#142b2a', muted: '#516660', line: '#d7e3de', teal: '#087356', soft: '#def4ea', warning: '#8a4900', warnBg: '#fff2dc' };

export function today() { return new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10); }
export function dateLabel(value: string) {
  const [year, month, day] = value.slice(0, 10).split('-');
  return day + '/' + month + '/' + year;
}

export function Screen({ children, title, subtitle, refresh, syncing = false }: {
  children: ReactNode; title: string; subtitle?: string; refresh?: () => void; syncing?: boolean;
}) {
  return <ScrollView style={styles.root} contentContainerStyle={styles.page} keyboardShouldPersistTaps="handled"
    refreshControl={refresh ? <RefreshControl refreshing={syncing} onRefresh={refresh} tintColor={color.teal} /> : undefined}>
    <View style={styles.heading}><Text accessibilityRole="header" style={styles.title}>{title}</Text>{subtitle && <Text style={styles.muted}>{subtitle}</Text>}</View>
    {children}
  </ScrollView>;
}

export function Card({ children, tone = 'paper' }: { children: ReactNode; tone?: 'paper' | 'green' }) {
  return <View style={[styles.card, tone === 'green' && styles.green]}>{children}</View>;
}
export function Heading({ children }: { children: ReactNode }) { return <Text accessibilityRole="header" style={styles.h2}>{children}</Text>; }
export function Body({ children, muted = false }: { children: ReactNode; muted?: boolean }) {
  return <Text style={muted ? styles.muted : styles.body}>{children}</Text>;
}
export function Banner({ children }: { children: ReactNode }) {
  return <Text accessibilityLiveRegion="polite" style={styles.banner}>{children}</Text>;
}
export function Metric({ label, value, dark = false }: { label: string; value: string; dark?: boolean }) {
  return <View style={{ gap: 5 }}><Text style={[styles.muted, dark && styles.light]}>{label}</Text><Text style={[styles.amount, dark && styles.light]}>{value}</Text></View>;
}
export function Action({ title, onPress, secondary = false, disabled = false }: {
  title: string; onPress: () => void; secondary?: boolean; disabled?: boolean;
}) {
  return <Pressable accessibilityRole="button" accessibilityState={{ disabled }} disabled={disabled} onPress={onPress}
    style={({ pressed }) => [styles.button, secondary && styles.secondary, (pressed || disabled) && { opacity: 0.6 }]}>
    <Text style={[styles.buttonText, secondary && styles.secondaryText]}>{title}</Text>
  </Pressable>;
}
export function Field({ label, ...props }: TextInputProps & { label: string }) {
  return <View style={{ gap: 5 }}><Text style={styles.label}>{label}</Text>
    <TextInput accessibilityLabel={label} placeholderTextColor={color.muted} style={styles.input} {...props} />
  </View>;
}
export function MoneyField({ currency='VND', value='', onChangeText, onBlur, onSelectionChange, ...props }: Omit<TextInputProps, 'value'> & {label:string;currency?:Currency;value?:string}) {
  const displayed=formatMoneyInput(value,currency);
  const [selection,setSelection]=useState<{start:number;end:number}>();
  const pending=useRef<{start:number;end:number}|undefined>(undefined);
  useEffect(()=>{pending.current=undefined;},[displayed,selection]);
  return <Field {...props} keyboardType={props.keyboardType??'default'} value={displayed} selection={selection}
    onChangeText={text=>{
      const formatted=editMoneyInput(displayed,text,currency);
      const cursor=moneyInputCaret(text,moneyEditEnd(displayed,text),formatted);
      const next={start:cursor,end:cursor};
      pending.current=formatted!==text?next:undefined;
      setSelection(next);
      onChangeText?.(formatted);
    }}
    onSelectionChange={event=>{
      const next=event.nativeEvent.selection;
      if(pending.current){
        if(next.start===pending.current.start&&next.end===pending.current.end)pending.current=undefined;
      }else setSelection(next);
      onSelectionChange?.(event);
    }}
    onBlur={event=>{pending.current=undefined;setSelection(undefined);onBlur?.(event);}} />;
}
export function Choice({ label, selected, onPress }: { label: string; selected: boolean; onPress: () => void }) {
  return <Pressable accessibilityRole="button" accessibilityState={{ selected }} onPress={onPress}
    style={[styles.choice, selected && { backgroundColor: color.soft, borderColor: color.teal }]}>
    <Text style={styles.label}>{label}</Text>
  </Pressable>;
}
export const styles = StyleSheet.create({
  root: { backgroundColor: color.bg, flex: 1 },
  page: { gap: 13, paddingHorizontal: 18, paddingTop: 14, paddingBottom: 34 },
  heading: { gap: 5, marginBottom: 4 },
  title: { color: color.ink, fontSize: 29, fontWeight: '800', letterSpacing: -0.8 },
  h2: { color: color.ink, fontSize: 17, fontWeight: '700' },
  muted: { color: color.muted, fontSize: 14, lineHeight: 20 },
  body: { color: color.ink, fontSize: 15, lineHeight: 21 },
  label: { color: color.ink, fontSize: 14, fontWeight: '600' },
  card: { gap: 10, borderRadius: 16, borderWidth: 1, borderColor: color.line, backgroundColor: color.paper, padding: 15 },
  green: { backgroundColor: '#143f35', borderColor: '#143f35', padding: 20 },
  light: { color: '#eafff4' },
  amount: { color: color.ink, fontSize: 25, fontWeight: '700', fontVariant: ['tabular-nums'] },
  banner: { backgroundColor: color.warnBg, color: color.warning, padding: 12, borderRadius: 10, lineHeight: 20 },
  button: { backgroundColor: color.teal, minHeight: 46, borderRadius: 10, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 12 },
  buttonText: { color: '#fff', fontWeight: '700', textAlign: 'center' },
  secondary: { backgroundColor: color.soft },
  secondaryText: { color: color.teal },
  input: { borderWidth: 1, borderColor: color.line, borderRadius: 10, minHeight: 46, padding: 10, fontSize: 16, color: color.ink, backgroundColor: color.paper },
  choices: { flexDirection: 'row', flexWrap: 'wrap', gap: 7 },
  choice: { paddingHorizontal: 10, paddingVertical: 8, minHeight: 42, justifyContent: 'center', borderWidth: 1, borderRadius: 9, borderColor: color.line, backgroundColor: color.paper },
  row: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 9, justifyContent: 'space-between' },
});
