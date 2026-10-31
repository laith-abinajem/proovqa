import { Bot, Eye, Lock, ShieldCheck } from 'lucide-react';
import { TopBar } from '../App.js';
import { ScanBox } from '../components/ScanBox.js';
import { PlanNotice } from './Plan.js';
import { tr } from '../i18n.js';

const safety = () => [
  { icon: <Lock size={16} />, title: tr('Read-only on live sites', 'قراءة فقط على المواقع الحية'), text: tr('Submit buttons are never clicked, and data-changing requests are blocked while Proov clicks through a live site.', 'لا ينقر Proov أبدًا على أزرار الإرسال، ويحظر أي طلب يغيّر البيانات أثناء تنقّله في موقع حي.') },
  { icon: <ShieldCheck size={16} />, title: tr('Your site stays private', 'موقعك يبقى خاصًا'), text: tr('Security details are shown only after you verify you own the domain. Shared links never include them.', 'لا تظهر تفاصيل الأمان إلا بعد توثيق ملكيتك للنطاق، ولا تتضمنها الروابط المشتركة أبدًا.') },
  { icon: <Bot size={16} />, title: tr('A polite bot', 'روبوت ملتزم'), text: tr('ProovBot obeys robots.txt and tests at most 4 pages at a time. Owners can opt out at any time.', 'يلتزم ProovBot بقواعد robots.txt ولا يختبر أكثر من 4 صفحات في الوقت نفسه، ويمكن لأصحاب المواقع طلب الاستبعاد في أي وقت.') },
  { icon: <Eye size={16} />, title: tr('Only proven bugs', 'أخطاء مثبتة فقط'), text: tr('Each finding is reproduced and checked against a rule before it reaches you; doubtful ones go to “Needs review”.', 'يُعاد إنتاج كل نتيجة وتُطابق مع قاعدة قبل أن تصلك، وتذهب النتائج غير المؤكدة إلى «بحاجة إلى مراجعة».') },
];

export function NewScan() {
  return (
    <>
      <TopBar crumbs={[{ label: tr('New scan', 'فحص جديد') }]} />
      <div className="content">
        <div className="page-head">
          <div>
            <div className="eyebrow lead">{tr('New scan', 'فحص جديد')}</div>
            <h1>{tr('Which site should Proov test?', 'أي موقع تريد أن يختبره Proov؟')}</h1>
            <div className="sub">{tr('Paste the address of a live site or a staging copy. Use “Preview plan” to see every page and the time it takes before anything runs.', 'الصق عنوان موقع حي أو نسخة تجريبية منه. استخدم «معاينة الخطة» لترى كل صفحة والوقت الذي يستغرقه الفحص قبل أن يبدأ أي شيء.')}</div>
          </div>
        </div>
        <PlanNotice />
        <ScanBox autoFocus />
        <h2 className="sec">{tr('Scan sizes', 'أحجام الفحص')}</h2>
        <div className="panel">
          <div className="grid-cells cols-4">
            <Size name={tr('This page', 'هذه الصفحة')} pages={tr('1 page', 'صفحة واحدة')} time={tr('~1 min', 'نحو دقيقة')} text={tr('Only the address you paste — one screen of a big app, also behind its test login.', 'العنوان الذي تلصقه فقط — شاشة واحدة من تطبيق كبير، وأيضًا بعد تسجيل الدخول بحساب الاختبار.')} />
            <Size name={tr('Quick', 'سريع')} pages={tr('≈10 pages', '≈10 صفحات')} time={tr('~2 min', 'نحو دقيقتين')} text={tr('Home and key pages; HTML checks on the rest. Good for a first look.', 'الصفحة الرئيسية والصفحات المهمة، وفحوصات HTML لبقية الصفحات. مناسب لنظرة أولى.')} />
            <Size name={tr('Standard', 'قياسي')} pages={tr('≈40 pages', '≈40 صفحة')} time={tr('~3 min', 'نحو 3 دقائق')} text={tr('Every kind of page, screenshots of all of them, 10 full browser tests.', 'كل أنواع الصفحات مع لقطات شاشة لها جميعًا، و10 اختبارات كاملة في المتصفح.')} />
            <Size name={tr('Deep', 'معمّق')} pages={tr('≈150 pages', '≈150 صفحة')} time={tr('~10 min', 'نحو 10 دقائق')} text={tr('Large stores and SaaS: 30 full browser tests and wider coverage.', 'للمتاجر الكبيرة ومنصات SaaS: 30 اختبارًا كاملًا في المتصفح وتغطية أوسع.')} />
          </div>
        </div>
        <h2 className="sec">{tr('Safe by design', 'آمن في تصميمه')}</h2>
        <div className="panel">
          <div className="grid-cells cols-4">
            {safety().map((x) => (
              <div key={x.title} className="stat">
                <div className="icon-tile">{x.icon}</div>
                <div style={{ fontWeight: 600, marginTop: 12 }}>{x.title}</div>
                <div className="faint" style={{ fontSize: 12.5, marginTop: 4 }}>
                  {x.text}
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </>
  );
}

function Size({ name, pages, time, text }: { name: string; pages: string; time: string; text: string }) {
  return (
    <div className="stat">
      <div className="eyebrow">{name}</div>
      <div className="v" style={{ fontSize: 22 }}>
        {pages}
        <small>{time}</small>
      </div>
      <div className="hint" style={{ fontSize: 12.5 }}>
        {text}
      </div>
    </div>
  );
}
