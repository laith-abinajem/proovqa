import { Bot, Eye, Lock, ShieldCheck } from 'lucide-react';
import { TopBar } from '../App.js';
import { ScanBox } from '../components/ScanBox.js';
import { PlanNotice } from './Plan.js';
import { tr } from '../i18n.js';

const safety = () => [
  { icon: <Lock size={13} />, title: tr('Read-only on live sites', 'قراءة فقط على المواقع الحية'), text: tr('Submit buttons are never clicked, and data-changing requests are blocked while Proov clicks through a live site.', 'لا ينقر Proov أبدًا على أزرار الإرسال، ويحظر أي طلب يغيّر البيانات أثناء تنقّله في موقع حي.') },
  { icon: <ShieldCheck size={13} />, title: tr('Your site stays private', 'موقعك يبقى خاصًا'), text: tr('Security details are shown only after you verify you own the domain. Shared links never include them.', 'لا تظهر تفاصيل الأمان إلا بعد توثيق ملكيتك للنطاق، ولا تتضمنها الروابط المشتركة أبدًا.') },
  { icon: <Bot size={13} />, title: tr('A polite bot', 'روبوت ملتزم'), text: tr('ProovBot obeys robots.txt and tests at most 4 pages at a time. Owners can opt out at any time.', 'يلتزم ProovBot بقواعد robots.txt ولا يختبر أكثر من 4 صفحات في الوقت نفسه، ويمكن لأصحاب المواقع طلب الاستبعاد في أي وقت.') },
  { icon: <Eye size={13} />, title: tr('Only proven bugs', 'أخطاء مثبتة فقط'), text: tr('Each finding is reproduced and checked against a rule before it reaches you; doubtful ones go to “Needs review”.', 'يُعاد إنتاج كل نتيجة وتُطابق مع قاعدة قبل أن تصلك، وتذهب النتائج غير المؤكدة إلى «بحاجة إلى مراجعة».') },
];

/** The scan page on its own, like a chat: one question, one box, the options in the pills under it. */
export function NewScan() {
  return (
    <>
      <TopBar crumbs={[{ label: tr('New scan', 'فحص جديد') }]} newScan={false} />
      <div className="ask">
        <div className="ask-inner">
          <h1 className="ask-title">{tr('What should Proov test?', 'ماذا تريد أن يختبر Proov؟')}</h1>
          <p className="ask-sub">{tr('Paste a live site or a staging copy. Proov tests every page in a real browser and reports only the bugs it proved.', 'الصق عنوان موقع حي أو نسخة تجريبية منه. يختبر Proov كل صفحة في متصفح حقيقي ولا يبلّغ إلا عن الأخطاء التي أثبتها.')}</p>
          <PlanNotice />
          <ScanBox autoFocus />
          <ul className="ask-safety">
            {safety().map((x) => (
              <li key={x.title} title={x.text}>
                {x.icon}
                {x.title}
              </li>
            ))}
          </ul>
        </div>
      </div>
    </>
  );
}
