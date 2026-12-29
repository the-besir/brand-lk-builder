'use client';

import { Icon, toast } from '@the-besir/ui';
import { useEffect, useState } from 'react';
import { api } from '@the-besir/web/client';

/**
 * 읽어주기 (안성깍두기와 같은 방식). 서버 /tts 가 Google AI 목소리(매달 무료 범위 안)로 WAV 를 주고,
 * 키가 없거나 무료 범위를 다 썼거나 실패하면 이 기기 목소리(speechSynthesis)로 읽는다.
 * 한 번에 하나만 읽는다. 다른 것을 읽거나 같은 버튼을 다시 누르면 멈춘다.
 */

/** 마크다운 · 표 · 링크를 읽기 좋은 글로 */
export function plainForSpeech(md: string): string {
  return md
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/!\[[^\]]*]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]+)]\([^)]*\)/g, '$1')
    .replace(/https?:\/\/\S+/g, ' ')
    .replace(/^\s*\|?\s*:?-{2,}.*$/gm, '')
    .replace(/\|/g, ', ')
    .replace(/^#+\s*/gm, '')
    .replace(/^\s*[-*•]\s+/gm, '')
    .replace(/[*_`~>]/g, '')
    .replace(/\[(핵심|주의|할 일)]\s*/g, '$1, ')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{2,}/g, '\n')
    .trim();
}

/** 서버 한 번에 400자 × 12조각까지. 문장 끝에서 자른다 */
export function chunksForSpeech(text: string, max = 380, limit = 12): string[] {
  const out: string[] = [];
  let cur = '';
  for (const s of text.split(/(?<=[.!?。…\n])\s*/)) {
    const part = s.trim();
    if (!part) continue;
    if ((cur + ' ' + part).trim().length > max && cur) {
      out.push(cur);
      cur = '';
    }
    cur = part.length > max ? part.slice(0, max) : (cur ? `${cur} ${part}` : part);
  }
  if (cur) out.push(cur);
  return out.slice(0, limit);
}

type Listener = (id: string | null) => void;
let playing: { id: string; stop: () => void } | null = null;
const listeners = new Set<Listener>();
const emit = () => listeners.forEach((l) => l(playing?.id ?? null));

export function stopSpeech() {
  const p = playing;
  playing = null;
  p?.stop();
  emit();
}

function deviceVoice(text: string, id: string) {
  const synth = typeof window !== 'undefined' ? window.speechSynthesis : undefined;
  if (!synth) {
    playing = null;
    emit();
    toast('이 기기에서는 읽어 줄 수 없어요.');
    return;
  }
  synth.cancel();
  const u = new SpeechSynthesisUtterance(text);
  u.lang = 'ko-KR';
  const ko = synth.getVoices().find((v) => v.lang?.startsWith('ko'));
  if (ko) u.voice = ko;
  u.onend = u.onerror = () => {
    if (playing?.id === id) {
      playing = null;
      emit();
    }
  };
  playing = { id, stop: () => synth.cancel() };
  emit();
  synth.speak(u);
}

/** 글을 읽는다. 같은 id 를 읽는 중이면 멈춘다 */
export async function speak(id: string, raw: string) {
  if (playing?.id === id) return stopSpeech();
  stopSpeech();
  const text = plainForSpeech(raw);
  if (!text) return;
  // 받아 오는 동안에도 '읽는 중'으로 보이고, 그때 누르면 취소된다
  let canceled = false;
  playing = { id, stop: () => (canceled = true) };
  emit();
  try {
    const { whole } = await api<{ whole: string }>('tts', { body: { texts: chunksForSpeech(text) } });
    if (canceled || playing?.id !== id) return;
    const audio = new Audio(`data:audio/wav;base64,${whole}`);
    audio.onended = audio.onerror = () => {
      if (playing?.id === id) {
        playing = null;
        emit();
      }
    };
    playing = { id, stop: () => audio.pause() };
    emit();
    await audio.play();
  } catch {
    // AI 목소리 키가 없거나 무료 범위를 다 썼거나 재생이 막혔으면 기기 목소리로
    if (canceled || playing?.id !== id) return;
    deviceVoice(text, id);
  }
}

/** 지금 읽는 글 id */
export function useSpeaking() {
  const [id, setId] = useState<string | null>(playing?.id ?? null);
  useEffect(() => {
    listeners.add(setId);
    return () => {
      listeners.delete(setId);
    };
  }, []);
  return id;
}

/** 읽어주기 버튼 (누르면 읽고, 읽는 중 누르면 멈춤) */
export function SpeakButton({ id, text, className = 'btn sm ghost' }: { id: string; text: string; className?: string }) {
  const on = useSpeaking() === id;
  useEffect(() => () => void (playing?.id === id && stopSpeech()), [id]);
  return (
    <button type="button" className={className} aria-pressed={on} aria-label={on ? '읽기 멈추기' : '소리로 읽어 주기'} title={on ? '읽기 멈추기' : '소리로 읽어 주기'} onClick={() => void speak(id, text)}>
      <Icon name={on ? 'stop' : 'spk'} size={14} />
      {on ? '멈추기' : '읽어 주기'}
    </button>
  );
}
