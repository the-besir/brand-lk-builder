'use client';

import { useCallback, useEffect, useState } from 'react';
import { Card, Empty, toast } from '@the-besir/ui';
import { api, useMe } from '@the-besir/web/client';
import { ChannelMark } from './channel-mark';
import { useChipSort } from './use-chip-sort';
import './mkt-settings.css';

type Ch = 'ig' | 'th' | 'nv';
const NAME: Record<Ch, string> = { ig: '인스타그램', th: '스레드', nv: '네이버 플레이스' };
interface Reply {
  channels: Partial<Record<Ch, string>>;
  commentTarget: 'all' | 'pos';
  tone: string;
  samples?: string[];
  signature?: string;
  bannedWords?: string[];
  timing: { collectMin: number; replyAfterMin: number; checkEveryMin: number; commentLateHours: number };
}
type Res = { ready: Record<Ch, string | null>; settings: Reply };

/** 고르면 말투 칸에 그대로 들어간다. 서버에는 지금처럼 글 한 줄로 저장한다 */
const TONES = [
  { name: '믿음직하게', tone: '믿음직하고 따뜻하게, 과장 없이', ex: '정성껏 봐 주셔서 감사합니다. 오래 살아도 편한 집이 되도록 꼼꼼히 시공했습니다.' },
  { name: '다정하게', tone: '다정하고 친근하게, 이모지는 한 개까지', ex: '예쁘게 봐 주셔서 고마워요! 궁금한 점은 언제든 편하게 물어봐 주세요 😊' },
  { name: '정중하게', tone: '깔끔하고 예의 바르게', ex: '소중한 댓글 남겨 주셔서 감사합니다. 상담이 필요하시면 언제든 말씀해 주세요.' },
  { name: '담백하게', tone: '짧고 담백하게', ex: '감사합니다. 자재 정보는 메시지로 보내 드리겠습니다.' },
];
const MAX_TAGS = 5;

/** 답글 예시 · 맺음말 · 넣지 않을 말 (더비서 라이트와 같은 이름 · 한도).
 *  서버가 settings 에 samples 를 내려주기 전에는 '준비 중'으로 잠근다 (모르는 항목은 서버가 조용히 버려서 저장된 것처럼 보인다). 내려주면 저절로 열린다 */
export interface ReplyExtra {
  samples: string[];
  signature: string;
  bannedWords: string[];
}
const MAX_SAMPLES = 5;
const MAX_BANNED = 30;

function ReplyMore({ v, disabled, save }: { v: ReplyExtra; disabled: boolean; save: (body: Partial<ReplyExtra>, msg: string) => Promise<boolean> }) {
  const [ex, setEx] = useState('');
  const [sig, setSig] = useState(v.signature);
  const [ban, setBan] = useState('');
  const fullEx = v.samples.length >= MAX_SAMPLES;
  const fullBan = v.bannedWords.length >= MAX_BANNED;
  const addEx = async () => {
    const t = ex.trim();
    if (!t || fullEx) return;
    if (v.samples.includes(t) || (await save({ samples: [...v.samples, t] }, '답글 예시를 넣었어요'))) setEx('');
  };
  const addBan = async () => {
    const t = ban.trim();
    if (!t || fullBan) return;
    if (v.bannedWords.includes(t) || (await save({ bannedWords: [...v.bannedWords, t] }, '넣지 않을 말에 넣었어요'))) setBan('');
  };
  return (
    <div className="lk-mset-more">
      <div>
        <b>답글 예시</b>
        <p>직접 단 답글을 2~3개 넣으면 비슷하게 써요. {MAX_SAMPLES}개까지 넣어요.</p>
        <div className="lk-mset-tagin">
          <textarea aria-label="답글 예시" rows={2} maxLength={200} value={ex} disabled={disabled || fullEx} onChange={(e) => setEx(e.target.value)} placeholder={fullEx ? '5개를 다 넣었어요' : '예: 예쁘게 봐 주셔서 감사합니다!'} />
          <button type="button" className="btn" disabled={disabled || fullEx || !ex.trim()} onClick={() => void addEx()}>
            넣기
          </button>
        </div>
        {v.samples.length > 0 && (
          <ul className="lk-mset-ex" aria-label="넣은 답글 예시">
            {v.samples.map((x, i) => (
              <li key={x}>
                <span>{x}</span>
                <button type="button" aria-label={`답글 예시 ${i + 1} 빼기`} disabled={disabled} onClick={() => void save({ samples: v.samples.filter((y) => y !== x) }, '답글 예시를 뺐어요')}>
                  ×
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      <div>
        <b>맺음말</b>
        <p>답글 끝에 붙여요. 비우면 붙이지 않아요.</p>
        <div className="lk-mset-tagin">
          <input aria-label="맺음말" maxLength={60} value={sig} disabled={disabled} onChange={(e) => setSig(e.target.value)} placeholder="예: 엘케이빌더 드림" />
          <button type="button" className="btn" disabled={disabled || sig.trim() === v.signature} onClick={() => void save({ signature: sig.trim() }, sig.trim() ? '맺음말을 저장했어요' : '맺음말을 뺐어요')}>
            저장
          </button>
        </div>
      </div>
      <div>
        <b>답글에 넣지 않을 말</b>
        <p>AI가 답글을 쓸 때 빼고 써요. 약속하기 어려운 말을 넣어 두세요.</p>
        <div className="lk-mset-tagin">
          <input
            aria-label="답글에 넣지 않을 말"
            maxLength={20}
            value={ban}
            disabled={disabled || fullBan}
            onChange={(e) => setBan(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.nativeEvent.isComposing) void addBan();
            }}
            placeholder={fullBan ? '30개를 다 넣었어요' : '예: 최저가'}
          />
          <button type="button" className="btn" disabled={disabled || fullBan || !ban.trim()} onClick={() => void addBan()}>
            넣기
          </button>
        </div>
        {v.bannedWords.length > 0 && (
          <ul className="lk-mset-tags" aria-label="넣은 말">
            {v.bannedWords.map((x) => (
              <li key={x}>
                {x}
                <button type="button" aria-label={`${x} 빼기`} disabled={disabled} onClick={() => void save({ bannedWords: v.bannedWords.filter((y) => y !== x) }, '넣지 않을 말에서 뺐어요')}>
                  ×
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

export function MktSettings() {
  const { me } = useMe();
  const canWrite = me?.access.insta === 'WRITE';
  const [d, setD] = useState<Res | null>(null);
  const [tags, setTags] = useState<string[] | null>(null);
  const [tone, setTone] = useState('');
  const [tagIn, setTagIn] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const r = await api<Res>('sns/comments?status=todo');
    setD(r);
    return r;
  }, []);
  useEffect(() => {
    load()
      .then((r) => setTone(r.settings.tone))
      .then(() => {
        // 댓글 화면의 '답글 설정'으로 오면 그 자리로
        const id = window.location.hash.slice(1);
        if (id) requestAnimationFrame(() => document.getElementById(id)?.scrollIntoView());
      })
      .catch((e: Error) => toast(e.message));
    api<string[]>('sns/tags')
      .then(setTags)
      .catch(() => setTags([]));
  }, [load]);

  const save = async (body: object, msg: string) => {
    setBusy(true);
    try {
      await api('sns/comments/settings', { method: 'PUT', body });
      await load();
      toast(msg);
      return true;
    } catch (e) {
      toast((e as Error).message);
      return false;
    } finally {
      setBusy(false);
    }
  };
  const saveTags = async (v: string[]) => {
    const before = tags;
    setTags(v);
    try {
      await api('sns/tags', { method: 'PUT', body: { tags: v } });
    } catch (e) {
      setTags(before);
      toast(`해시태그를 저장하지 못했어요. ${(e as Error).message}`);
    }
  };
  const { bind } = useChipSort(tags ?? [], (v) => void saveTags(v));
  const addTag = () => {
    const v = tagIn.replace(/^#+/, '').replace(/\s+/g, '');
    if (!v || !tags || tags.length >= MAX_TAGS) return;
    if (!tags.includes(v)) void saveTags([...tags, v]);
    setTagIn('');
  };

  if (!d)
    return (
      <Card title="답글 설정">
        <Empty>불러오는 중</Empty>
      </Card>
    );
  const st = d.settings;
  const t = st.timing;
  const h = t.collectMin / 60;
  const dirty = tone.trim() !== st.tone;

  return (
    <>
      <section id="tone">
        <Card title="답글 말투">
          <p className="lk-mset-p">AI 가 쓰는 댓글 초안과 자동 답글에 함께 쓰여요.</p>
          <div className="lk-mset-tones" role="radiogroup" aria-label="말투 고르기">
            {TONES.map((x) => (
              <button key={x.name} type="button" role="radio" aria-checked={tone.trim() === x.tone} disabled={!canWrite} onClick={() => setTone(x.tone)}>
                <b>{x.name}</b>
                <span>“{x.ex}”</span>
              </button>
            ))}
          </div>
          <label className="lk-mset-f">
            <span>직접 고쳐 쓰기</span>
            <input value={tone} maxLength={200} disabled={!canWrite} onChange={(e) => setTone(e.target.value)} placeholder="예: 믿음직하고 따뜻하게, 과장 없이" />
          </label>
          {dirty && (
            <div className="lk-mset-save">
              <button className="btn" onClick={() => setTone(st.tone)}>
                되돌리기
              </button>
              <button className="btn acc" disabled={busy || !tone.trim()} onClick={() => void save({ tone: tone.trim() }, '말투를 저장했어요.')}>
                말투 저장
              </button>
            </div>
          )}
        </Card>
      </section>

      <section id="more">
        <Card title="답글 더 맞추기" right={st.samples ? undefined : <span className="tag">준비 중</span>}>
          <p className="lk-mset-p">{st.samples ? '고른 말투에 더해 AI 가 답글을 쓸 때 참고해요.' : '아직 준비하고 있어요. 준비되면 바로 쓸 수 있어요.'}</p>
          <ReplyMore v={{ samples: st.samples ?? [], signature: st.signature ?? '', bannedWords: st.bannedWords ?? [] }} disabled={!canWrite || busy || !st.samples} save={save} />
        </Card>
      </section>

      <section id="auto">
        <Card title="자동 답글">
          <p className="lk-mset-p">켠 뒤에 달린 댓글부터 고른 말투로 달아요. 질문 댓글에는 달지 않으니 직접 답해 주세요.</p>
          <ul className="lk-mset-rows">
            {(['ig', 'th', 'nv'] as const).map((ch) => {
              const linked = d.ready[ch] != null;
              const on = !!st.channels[ch];
              return (
                <li key={ch}>
                  <ChannelMark ch={ch} />
                  <span className="grow">
                    <b>{NAME[ch]}</b>
                    <small>
                      {ch === 'nv'
                        ? linked
                          ? '방문자 리뷰에 달아요 (켠 날 작성된 리뷰부터)'
                          : '개발사 계정과 플레이스 주소를 넣으면 켤 수 있어요'
                        : linked
                          ? '댓글에 달아요'
                          : '계정을 연결하면 켤 수 있어요'}
                    </small>
                  </span>
                  <button
                    type="button"
                    role="switch"
                    className="lk-switch"
                    aria-checked={on}
                    aria-label={`${NAME[ch]} 자동 답글`}
                    disabled={!canWrite || busy || (!linked && !on)}
                    onClick={() => void save({ channel: ch, on: !on }, on ? `${NAME[ch]} 자동 답글을 껐어요.` : `${NAME[ch]} 자동 답글을 켰어요.`)}
                  >
                    <i />
                  </button>
                </li>
              );
            })}
          </ul>
          <label className="lk-mset-f">
            <span>어떤 댓글에 달까요</span>
            <select
              value={st.commentTarget}
              disabled={!canWrite || busy}
              onChange={(e) => void save({ commentTarget: e.target.value }, '자동 답글 대상을 바꿨어요.')}
            >
              <option value="all">질문 빼고 모든 댓글</option>
              <option value="pos">좋은 댓글만</option>
            </select>
          </label>
          <dl className="lk-mset-time">
            <dt>가져오기</dt>
            <dd>{h}시간마다</dd>
            <dt>답글 달기</dt>
            <dd>
              가져오고 {t.replyAfterMin}분 뒤, {t.checkEveryMin}분마다 확인할 때
            </dd>
            <dt>실제로 달리는 때</dt>
            <dd>
              댓글이 달리고 {h}시간 ~ {h}시간 {t.replyAfterMin + t.checkEveryMin}분 뒤쯤
            </dd>
            <dt>늦은 댓글</dt>
            <dd>가져오고 {t.commentLateHours}시간 넘게 지난 댓글에는 달지 않아요</dd>
          </dl>
        </Card>
      </section>

      <section id="tags">
        <Card title="게시물 해시태그">
          <p className="lk-mset-p">새 게시물을 만들 때 자동으로 들어가요. 인스타그램 제한에 맞춰 {MAX_TAGS}개까지 넣고, 끌어서 순서를 바꿔요.</p>
          <div className="lk-mset-tagin">
            <input
              aria-label="해시태그"
              value={tagIn}
              disabled={!canWrite || (tags?.length ?? 0) >= MAX_TAGS}
              onChange={(e) => setTagIn(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.nativeEvent.isComposing) addTag();
              }}
              placeholder={(tags?.length ?? 0) >= MAX_TAGS ? '5개를 다 넣었어요' : '예: 완주인테리어'}
            />
            <button className="btn" disabled={!tagIn.trim()} onClick={addTag}>
              넣기
            </button>
          </div>
          {tags && tags.length > 0 && (
            <ul className="lk-mset-tags" aria-label="넣은 해시태그. 끌거나 좌우 화살표로 순서를 바꿔요">
              {tags.map((x, i) => (
                <li key={x} tabIndex={canWrite ? 0 : undefined} {...(canWrite ? bind(i) : {})}>
                  #{x}
                  <button type="button" data-chip-x aria-label={`#${x} 빼기`} disabled={!canWrite} onClick={() => void saveTags(tags.filter((y) => y !== x))}>
                    ×
                  </button>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </section>
    </>
  );
}
