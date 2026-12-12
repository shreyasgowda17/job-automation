import type { Stats } from '../types';

export default function Tiles({ s }: { s: Stats | null }) {
  return (
    <section className="tiles">
      <div className="tile"><span>Applied today</span><strong>{s?.appliedToday ?? 0}</strong></div>
      <div className="tile"><span>Spam & duplicates blocked today</span><strong>{s?.spamToday ?? 0}</strong></div>
      <div className="tile"><span>Jobs checked today</span><strong>{s?.seenToday ?? 0}</strong></div>
      <div className="tile"><span>Applied all time</span><strong>{s?.applied ?? 0}</strong></div>
      <div className="tile"><span>Recruiter questions answered</span><strong>{s?.questionsAnswered ?? 0}</strong></div>
    </section>
  );
}
