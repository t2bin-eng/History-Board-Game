import { Check, Crop, MapPin, X } from "lucide-react";
import { useMemo, useState } from "react";
import { placeOf, placesLike } from "../doc/places";
import { cleanTitle, parseWhen, REGIONS, suggest, TITLE_MAX, whenText, yearLabel, type Region, type RefEvent, type When } from "../doc/timeline";
import type { Area } from "../doc/stickerFn";
import type { Snippets } from "../view/snippets";
import { SpotArt } from "./timelineBits";

// 연표의 사건 넣기·고치기 (v1.13)

/** 쓰던 것: 필기 자리를 고르러 창을 닫았다 열어도 이어서 */
export interface TimeDraft {
  /** 이미 넣은 사건을 고치는 중이면 그 id */
  id?: string;
  t: string;
  when: string;
  r: Region[];
  p: string;
  spot?: { docId: string; pageId: string; area?: Area };
}

export interface FormValue extends When {
  t: string;
  r: Region[];
  p: string;
}

export function TimelineForm({ draft, own, snippets, onSave, onPick, onCancel }: { draft: TimeDraft; own: boolean; snippets: Snippets | null; onSave: (v: FormValue, d: TimeDraft) => void; onPick?: (d: TimeDraft) => void; onCancel: () => void }) {
  const [d, setD] = useState(draft);
  const [tried, setTried] = useState(false);
  const when = parseWhen(d.when);
  const name = cleanTitle(d.t);
  const place = d.p.trim() ? placeOf(d.p) : null;
  const ideas = useMemo(() => (own && d.t !== draft.t ? suggest(d.t) : []), [own, d.t, draft.t]);
  const spots = useMemo(() => placesLike(d.p), [d.p]);
  const take = (r: RefEvent) => setD((x) => ({ ...x, t: r.t, when: whenText(r), r: r.r.slice(0, 3), p: r.p ?? "" }));
  const save = () => {
    setTried(true);
    if (!when || !name || (d.p.trim() && !place)) return;
    onSave({ ...when, t: name, r: d.r, p: place?.name ?? "" }, d);
  };
  return (
    <form
      className="tl-form"
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
    >
      <div className="tl-fields">
        <label>
          때
          <input value={d.when} aria-label="때" autoFocus={!d.when} placeholder="1876 · 1840~1842" aria-invalid={(tried || d.when.length > 3) && !when} onChange={(e) => setD({ ...d, when: e.target.value })} />
        </label>
        <label className="wide">
          사건
          <input value={d.t} aria-label="사건 이름" maxLength={TITLE_MAX} placeholder="강화도 조약" aria-invalid={tried && !name} onChange={(e) => setD({ ...d, t: e.target.value })} />
        </label>
        <label>
          곳
          <input value={d.p} aria-label="곳" placeholder="지도에 찍을 지명" aria-invalid={tried && !!d.p.trim() && !place} onChange={(e) => setD({ ...d, p: e.target.value })} />
        </label>
      </div>
      {ideas.length > 0 && ideas[0].t !== d.t && (
        <div className="tl-ideas" aria-label="이 사건인가요">
          {ideas.map((r) => (
            <button key={`${r.y}${r.t}`} type="button" onClick={() => take(r)}>
              <b>{yearLabel(r)}</b> {r.t}
            </button>
          ))}
        </div>
      )}
      {spots.length > 0 && (
        <div className="tl-ideas" aria-label="이곳인가요">
          {spots.map((x) => (
            <button key={x.name} type="button" onClick={() => setD({ ...d, p: x.name })}>
              <MapPin size={14} /> {x.name}
            </button>
          ))}
        </div>
      )}
      {tried && !!d.p.trim() && !place && !spots.length && <p className="tl-warn">지도에 없는 지명입니다. 가까운 도시 이름을 쓰거나 비워 두세요.</p>}
      {(tried || d.when.length > 3) && !when && <p className="tl-warn">1876, 1840~1842, 기원전 221, 1919.3.1처럼 써 주세요.</p>}
      <div className="tl-form-foot">
        <div className="tl-regions" role="group" aria-label="나라">
          {REGIONS.map((r) => {
            const on = d.r.includes(r.id);
            return (
              <button key={r.id} type="button" aria-pressed={on} style={{ "--c": r.color } as React.CSSProperties} onClick={() => setD({ ...d, r: on ? d.r.filter((x) => x !== r.id) : [...d.r, r.id].slice(-3) })}>
                {r.name}
              </button>
            );
          })}
        </div>
        {own && d.spot?.area && <SpotArt spot={d.spot} snippets={snippets} width={320} label="고른 필기 자리" onClick={onPick && (() => onPick(d))} />}
        {own && onPick && (
          <button type="button" className="tl-btn" onClick={() => onPick(d)}>
            <Crop size={16} /> {d.spot ? "자리 다시 고르기" : "필기 자리 고르기"}
          </button>
        )}
        <span className="tl-end">
          <button type="button" className="tl-btn" onClick={onCancel}>
            <X size={16} /> 취소
          </button>
          <button type="submit" className="tl-btn primary">
            <Check size={16} /> {own && !d.id ? "넣기" : "저장"}
          </button>
        </span>
      </div>
    </form>
  );
}
