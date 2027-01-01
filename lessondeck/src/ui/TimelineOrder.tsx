import { Check, RotateCcw, Shuffle, X } from "lucide-react";
import { useState } from "react";
import { byTime, checkOrder, dayText, pickOrder, regionColor, yearLabel, type TimeEvent } from "../doc/timeline";

// 순서 맞추기 (v1.13): 섞인 사건을 먼저 일어난 것부터 누른다. 결과는 남기지 않는다

const ASK = 5;

export function TimelineOrder({ events, onPress }: { events: readonly TimeEvent[]; onPress: (e: TimeEvent) => void }) {
  const [asked, setAsked] = useState(() => pickOrder(events, ASK));
  const [chosen, setChosen] = useState<string[]>([]);
  const [done, setDone] = useState(false);
  const again = (list = pickOrder(events, ASK)) => {
    setAsked(list);
    setChosen([]);
    setDone(false);
  };
  if (asked.length < 3) return <p className="cl-empty">때가 다른 사건이 셋은 있어야 순서를 맞출 수 있습니다.</p>;
  const order = chosen.map((k) => asked.find((e) => e.key === k)!);
  const right = done ? checkOrder(order) : [];
  const good = right.filter(Boolean).length;
  return (
    <div className="tl-order">
      <p className="tl-ask">{!done ? "먼저 일어난 것부터 차례로 누르세요" : good === asked.length ? "모두 맞았습니다" : `${asked.length}개 가운데 ${good}개가 제자리입니다`}</p>
      <ul className={done ? "done" : undefined}>
        {(done ? order : asked).map((e, i) => {
          const at = chosen.indexOf(e.key);
          return (
            <li key={e.key}>
              <button
                className={`tl-card${at >= 0 ? " on" : ""}${done ? (right[i] ? " right" : " wrong") : ""}`}
                style={{ "--c": regionColor(e.r) } as React.CSSProperties}
                aria-pressed={at >= 0}
                onClick={() => (done ? onPress(e) : setChosen(at >= 0 ? chosen.filter((k) => k !== e.key) : [...chosen, e.key]))}
              >
                <i>{done ? right[i] ? <Check size={18} /> : <X size={18} /> : at >= 0 ? at + 1 : ""}</i>
                <b>{e.t}</b>
                {done && (
                  <span>
                    {yearLabel(e)}
                    {e.m && <small>{dayText(e)}</small>}
                  </span>
                )}
              </button>
            </li>
          );
        })}
      </ul>
      {done && good < asked.length && (
        <ol className="tl-answer" aria-label="바른 순서">
          {[...asked].sort(byTime).map((e) => (
            <li key={e.key}>
              <b>{yearLabel(e)}</b> {e.t}
            </li>
          ))}
        </ol>
      )}
      <div className="tl-order-foot">
        {!done ? (
          <>
            <button className="tl-btn" onClick={() => again()}>
              <Shuffle size={16} /> 다른 사건으로
            </button>
            <button className="tl-btn primary" disabled={chosen.length < asked.length} onClick={() => setDone(true)}>
              <Check size={16} /> 확인
            </button>
          </>
        ) : (
          <>
            {good < asked.length && (
              <button className="tl-btn" onClick={() => again([...asked].sort(() => Math.random() - 0.5))}>
                <RotateCcw size={16} /> 같은 사건 다시
              </button>
            )}
            <button className="tl-btn primary" onClick={() => again()}>
              <Shuffle size={16} /> 다음 문제
            </button>
          </>
        )}
      </div>
    </div>
  );
}
