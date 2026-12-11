// What a running scan asks the person who started it, with short answers to pick and a box to type one.
import type { ScanQuestion } from '@proov/core';
import { MessageCircleQuestion } from 'lucide-react';
import { useState } from 'react';
import { api } from '../api.js';
import { tr } from '../i18n.js';
import { useToast } from '../ui.js';

/** The open questions first; once all are settled, what was said, so the person sees it was heard. */
export function ScanQuestions({ scanId, questions }: { scanId: string; questions: ScanQuestion[] }) {
  const toast = useToast();
  const [typed, setTyped] = useState<Record<string, string>>({});
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState<ScanQuestion[] | null>(null);
  // What this page sent shows until the scan's own copy has caught up with it.
  const settledIn = (qs: ScanQuestion[]) => qs.filter((q) => q.answer || q.skipped).length;
  const shown = sent && settledIn(sent) > settledIn(questions) ? sent : questions;
  const open = shown.filter((q) => !q.answer && !q.skipped);
  if (!shown.length) return null;

  const send = async (body: { answers?: { id: string; answer: string }[]; skip?: true }) => {
    setSending(true);
    try {
      setSent((await api.answerScan(scanId, body)).questions);
    } catch (e) {
      toast((e as Error).message, true);
    } finally {
      setSending(false);
    }
  };
  const answer = (id: string, text: string) => {
    const a = text.trim();
    if (a) void send({ answers: [{ id, answer: a }] });
  };

  return (
    <div className="panel" style={{ marginTop: 16, borderColor: open.length ? 'color-mix(in srgb, var(--info) 45%, var(--border))' : undefined }}>
      <div className="panel-head">
        <MessageCircleQuestion size={15} color="var(--info)" />
        <span className="title">{open.length ? tr('Proov has a question for you', 'لدى Proov سؤال لك') : tr('Your answers', 'إجاباتك')}</span>
        <span className="faint" style={{ fontSize: 12, flex: 1 }}>
          {open.length
            ? tr('It keeps testing while you answer; answers given before its journeys and forms start are used by them.', 'يستمر في الاختبار أثناء إجابتك؛ والإجابات التي تصل قبل بدء رحلاته ونماذجه تُستخدم فيها.')
            : tr('Proov uses them before the scan ends.', 'يستخدمها Proov قبل انتهاء الفحص.')}
        </span>
        {open.length ? (
          <button className="btn sm" disabled={sending} onClick={() => void send({ skip: true })}>
            {tr('Go on without answering', 'تابع بدون إجابة')}
          </button>
        ) : null}
      </div>
      <div>
        {shown.map((q) => {
          const settled = !!q.answer || !!q.skipped;
          return (
            <div key={q.id} className="item" style={{ display: 'block', padding: '12px 18px' }}>
              <div dir="auto" style={{ fontWeight: 600 }}>
                {q.ask}
              </div>
              {q.why ? (
                <div className="faint" style={{ fontSize: 12.5, marginTop: 3 }} dir="auto">
                  {q.why}
                </div>
              ) : null}
              {settled ? (
                <div className="muted" style={{ fontSize: 13, marginTop: 8 }} dir="auto">
                  {q.answer ? `${tr('You said: ', 'قلت: ')}${q.answer}` : tr('Not answered: Proov goes on without it.', 'بدون إجابة: يتابع Proov بدونها.')}
                </div>
              ) : (
                <>
                  {q.options.length ? (
                    <div className="row" style={{ gap: 6, flexWrap: 'wrap', marginTop: 10 }}>
                      {q.options.map((o) => (
                        <button key={o} type="button" className="pill" disabled={sending} onClick={() => answer(q.id, o)} dir="auto">
                          {o}
                        </button>
                      ))}
                    </div>
                  ) : null}
                  <form
                    className="row"
                    style={{ gap: 8, marginTop: 10 }}
                    onSubmit={(e) => {
                      e.preventDefault();
                      answer(q.id, typed[q.id] ?? '');
                    }}
                  >
                    <input
                      className="input"
                      style={{ flex: 1 }}
                      dir="auto"
                      maxLength={300}
                      value={typed[q.id] ?? ''}
                      onChange={(e) => setTyped({ ...typed, [q.id]: e.target.value })}
                      aria-label={q.ask}
                      placeholder={q.options.length ? tr('Or type your answer', 'أو اكتب إجابتك') : tr('Type your answer', 'اكتب إجابتك')}
                    />
                    <button className="btn sm primary" type="submit" disabled={sending || !(typed[q.id] ?? '').trim()}>
                      {tr('Send', 'إرسال')}
                    </button>
                  </form>
                  <div className="faint" style={{ fontSize: 11.5, marginTop: 6 }}>
                    {tr('Never a password or a card number here.', 'لا تكتب هنا كلمة مرور أو رقم بطاقة.')}
                  </div>
                </>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
